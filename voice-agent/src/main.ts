import { ServerOptions, cli, defineAgent, inference, voice } from '@livekit/agents';
import { RoomEvent } from '@livekit/rtc-node';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { type Meta, createInterviewer } from './agent.ts';

// LIVEKIT_URL/API_KEY/API_SECRET, plus APP_URL and INTERVIEW_AGENT_SECRET for reporting back to the app
dotenv.config({ path: '.env.local' });

type Line = { role: 'agent' | 'candidate'; text: string };

/** Hands the transcript to the app, which stores it and runs the AI evaluation. Retries: it's the only copy. */
async function report(sessionId: string, transcript: Line[]) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(`${process.env.APP_URL}/api/interview/complete`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.INTERVIEW_AGENT_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sessionId, transcript }),
    }).catch((e) => (console.error('report failed', e), null));
    if (res && res.status < 500) return; // 204 stored, 409 already stored
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  console.error('report: giving up', sessionId, `${transcript.length} lines`); // no transcript content in logs
}

export default defineAgent({
  entry: async (ctx) => {
    const meta = JSON.parse(ctx.job.metadata || '{}') as Meta;
    if (!meta.sessionId) throw new Error('missing interview metadata');

    // LiveKit Inference: AssemblyAI Universal-3.6 Pro STT, Gemma 4 (in agent.ts), Inworld TTS mini, with the audio
    // turn detector deciding when the candidate has finished speaking. The old universal-streaming model was US
    // English only and garbled accented speech; U3 Pro handles Indian and other English accents, is biased by the
    // interviewer's last question (the SDK sends it as agent_context) and by the names/terms of this call below.
    const { job, candidate: c } = meta;
    // Plus the candidate's skills and employers and the JD's jargon, picked by the app (AssemblyAI caps this at 100)
    const keyterms = [
      ...new Set(
        [job.company, job.title, c.name, c.city, c.role, ...(meta.keyterms ?? [])]
          .filter(Boolean)
          .map((t) => t.slice(0, 50)),
      ),
    ].slice(0, 100);
    const session = new voice.AgentSession({
      stt: new inference.STT({
        model: 'assemblyai/universal-3-6-pro',
        language: 'en',
        modelOptions: {
          keyterms_prompt: keyterms,
          // AssemblyAI's own noise suppression. Their guidance: don't clean audio before the model (we used to run
          // ai-coustics here), its artifacts cost more accuracy than the noise; candidates are mostly on laptop mics.
          voice_focus: 'far-field',
        },
      }),
      tts: new inference.TTS({ model: 'inworld/inworld-tts-1.5-mini', voice: 'Ashley' }),
      turnHandling: {
        turnDetection: new inference.TurnDetector(),
        // Candidates pause to think mid-answer: the detector's chat-tuned defaults (300 ms / 2.5 s) cut them into
        // fragments, and U3 Pro's final text can land after a 300 ms commit. Costs ~300 ms of reply latency.
        endpointing: { minDelay: 600, maxDelay: 4000 },
        // Keeps talking through "mhm" / "right" instead of stopping at every backchannel
        interruption: { mode: 'adaptive' },
        // Starts the reply, and its audio, while the turn detector is still deciding: ~0.1-0.2 s off every turn
        preemptiveGeneration: { enabled: true, preemptiveTts: true },
      },
    });

    const transcript: Line[] = [];
    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, ({ item }) => {
      if (
        item.type !== 'message' ||
        (item.role !== 'user' && item.role !== 'assistant') ||
        !item.textContent
      )
        return;
      transcript.push({
        role: item.role === 'user' ? 'candidate' : 'agent',
        text: item.textContent,
      });
    });
    // Ends on end_interview, the time limit, or the candidate leaving. Closing deletes the room, which hangs up their page.
    // Report on close rather than only at job shutdown, which runs after a teardown that can stall for a minute.
    let reported: Promise<void> | undefined;
    let noShow = false; // pre-warmed during the mic check, but the candidate never pressed Start: nothing to report
    const reportOnce = () =>
      (reported ??= noShow ? Promise.resolve() : report(meta.sessionId, transcript));
    session.on(
      voice.AgentSessionEventTypes.Close,
      () => void reportOnce().finally(() => ctx.shutdown('interview over')),
    );
    ctx.addShutdownCallback(reportOnce);

    const hangUp = async () => session.shutdown({ reason: 'interview over' });
    let started = 0; // when the candidate joined: the clock the interviewer paces its questions by
    const secondsLeft = () => meta.seconds - (started ? (Date.now() - started) / 1000 : 0);
    await session.start({
      agent: createInterviewer(meta, hangUp, secondsLeft),
      room: ctx.room,
      inputOptions: {
        deleteRoomOnClose: true,
      },
    });
    await ctx.connect();
    // The app dispatches us while the candidate checks their mic (warmInterview), so wait for them, but not forever.
    // Greet only once they're really in (a reply queued earlier can stall).
    const joined = await Promise.race([
      ctx.waitForParticipant().then(() => true),
      new Promise<false>((r) => setTimeout(r, 15 * 60_000, false)),
    ]);
    if (!joined) {
      noShow = true;
      return session.shutdown({ reason: 'candidate never joined' });
    }

    started = Date.now();
    // Scripted, not generated: the first words play as soon as TTS is ready instead of waiting on the LLM.
    // It goes into the chat context, so the model knows question 1 has been asked.
    const first = meta.candidate.name.split(' ')[0] || 'there';
    const minutes = Math.round(meta.seconds / 60);
    if (meta.questions[0]) {
      session.say(
        `Hi ${first}, I'm calling from ${meta.job.company}. This is a quick ${minutes} minute chat about the ${meta.job.title} role. Let's start. ${meta.questions[0]}`,
      );
    } else {
      session.generateReply({
        instructions: `Greet ${first} and say you're calling from ${meta.job.company} about the ${meta.job.title} role.`,
      });
    }
    // A dropped connection doesn't end the session (only hanging up does), so the agent is still here when they rejoin
    ctx.room.on(RoomEvent.ParticipantConnected, () => {
      session.generateReply({
        instructions:
          'The candidate just reconnected after their connection dropped. Welcome them back in a few words and repeat your last question.',
      });
    });

    // Time limit: a nudge 30 s before; at the limit let the current sentence finish, then cut regardless 10 s later
    const ms = Math.max(10, meta.seconds) * 1000;
    const nudge = setTimeout(() => {
      session.generateReply({
        instructions:
          'Time is almost up. Do not ask new questions. Briefly thank the candidate, then call end_interview.',
      });
    }, ms - 30_000);
    const end = setTimeout(() => session.shutdown({ drain: true, reason: 'time limit' }), ms);
    const cut = setTimeout(
      () => session.shutdown({ drain: false, reason: 'time limit' }),
      ms + 10_000,
    );
    ctx.addShutdownCallback(
      async () => (clearTimeout(nudge), clearTimeout(end), clearTimeout(cut)),
    );
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    // The app dispatches by name (LIVEKIT_AGENT_NAME); local dev uses its own name so it never takes production calls
    agentName: process.env.AGENT_NAME || 'interview-agent',
  }),
);
