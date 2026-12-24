import { expect, test } from 'vitest';
import { paceNote, stripLabels } from './agent.ts';

test('stripLabels drops STT non-speech labels, keeps real words', () => {
  expect(stripLabels('Silence.')).toBe('');
  expect(stripLabels('Silence. Hi Alex,')).toBe('Hi Alex,');
  expect(stripLabels('[noise] I used React. (inaudible) Then Next.js.')).toBe(
    'I used React. Then Next.js.',
  );
  expect(stripLabels('Sure. Silence. We cut the noise floor.')).toBe(
    'Sure. We cut the noise floor.',
  );
  expect(stripLabels('Background noise was an issue in the music app.')).toBe(
    'Background noise was an issue in the music app.',
  );
});

const questions = [
  'Why do you want this role?',
  'Tell me about a project you are proud of.',
  'How do you handle tight deadlines?',
];
const agent = (text: string) => ({ role: 'assistant', text });
const user = (text: string) => ({ role: 'user', text });
const greeting = agent(`Hi Sam, a quick chat about the Developer role. ${questions[0]}`);

test('paceNote offers one follow-up, then moves to the next question', () => {
  const first = paceNote(questions, [greeting, user('I like the product.')], 250);
  expect(first).toContain('concrete example');
  expect(first).toContain(questions[1]);
  const after = [greeting, user('I like it.'), agent('Which part of it?'), user('The sync.')];
  expect(paceNote(questions, after, 220)).toContain('follow-up is used');
  expect(paceNote(questions, after, 220)).toContain(questions[1]);
});

test('paceNote skips the follow-up when the remaining questions need the time', () => {
  expect(paceNote(questions, [greeting, user('I like the product.')], 100)).toContain(
    'no follow-up',
  );
  expect(paceNote(questions, [greeting, user('I like the product.')], 25)).toContain('Time is up');
});

test('paceNote does not count a repeat request as an answer', () => {
  const turns = [greeting, user('Sorry, can you repeat that?')];
  expect(paceNote(questions, turns, 250)).toContain('do not move on');
  turns.push(agent('Sure, why do you want this role?'), user('I like the product.'));
  expect(paceNote(questions, turns, 230)).toContain('concrete example');
});

test('paceNote knows the last question', () => {
  const turns = [
    greeting,
    user('Product.'),
    agent(`Okay. ${questions[1]}`),
    user('A sync tool.'),
    agent(`Right. ${questions[2]}`),
    user('I cut scope early and tell people.'),
  ];
  expect(paceNote(questions, turns, 150)).toContain('last question');
  expect(paceNote(questions, turns, 50)).toContain('call end_interview');
  expect(paceNote([], turns, 50)).toBe('');
});
