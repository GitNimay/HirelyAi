# Notifications

Everything that happens to a member's account reaches them: in the app right away, and by email when it matters.
This page is the plan the system is built on: what we learned from LinkedIn, X, Indeed and the ATS tools, what gets
sent where, and how the pieces fit.

## What the big platforms do

| Pattern                                                                                                            | Who does it                                          | What we took                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Group repeat activity into one row ("Ada, Bo and 3 others liked your post")                                        | LinkedIn, X                                          | Already in place: one row per (recipient, type, subject), actors added to it           |
| Per-topic settings, each with in-app and email switches and an email frequency (individual / weekly / recommended) | LinkedIn                                             | Groups below, each with an in-app switch and email: right away, in the summary, or off |
| One digest of unread notifications instead of an email per event                                                   | X ("Email me when I have new notifications"), Linear | Daily or weekly unread summary                                                         |
| In-app first; email only if it's still unseen after a while                                                        | LinkedIn, Knock and Liveblocks guides                | "Right away" emails wait 5–15 minutes and are dropped if read or seen meanwhile        |
| Employers: individual emails for the first few applicants, then a daily summary                                    | Indeed                                               | Applicant emails stop after the 3rd on a job; the rest go in the summary               |
| Candidates: emails when an employer moves their application                                                        | Indeed, LinkedIn                                     | Shortlisted and not-selected are always emailed                                        |
| Reminder before an assessment deadline                                                                             | Greenhouse, Talview                                  | "Your screening closes within a day" reminder                                          |
| One-click unsubscribe headers (RFC 8058), required by Gmail and Yahoo for bulk senders since 2024                  | Gmail, Yahoo                                         | `List-Unsubscribe` + `List-Unsubscribe-Post` on every notification email               |
| Growth nudges ("add a headline", "people you may know"), which members can turn off                                | LinkedIn, X                                          | Suggestions: in the app only, rationed, withdrawn once done                            |

## Every event, and where it goes

| Event                                                                     | Who hears                                | In app | Email (default)                                                  |
| ------------------------------------------------------------------------- | ---------------------------------------- | ------ | ---------------------------------------------------------------- |
| Reaction, repost                                                          | Post author                              | ✓      | Summary                                                          |
| Comment on your post                                                      | Post author                              | ✓      | Summary (can be "right away")                                    |
| Comment in a thread you're in                                             | Earlier commenters                       | ✓      | Summary                                                          |
| **@mention** in a post or comment                                         | Mentioned member                         | ✓      | **Right away**                                                   |
| New post from someone you follow / are connected to                       | Followers (connections first, up to 200) | ✓      | Summary                                                          |
| Job posted by someone you follow                                          | Followers                                | ✓      | Summary                                                          |
| New follower                                                              | Followed member                          | ✓      | Summary                                                          |
| **Connection invitation**, invitation accepted                            | The other member                         | ✓      | **Right away**                                                   |
| **Made a company page admin**                                             | New admin                                | ✓      | **Right away**                                                   |
| **New applicant**                                                         | Job poster                               | ✓      | **Right away** for the first 3, then summary                     |
| **Screening finished and graded** (MCQ, voice, AI interview)              | Job poster                               | ✓      | **Right away** for the first 3, then summary                     |
| Application viewed                                                        | Applicant                                | ✓      | Summary                                                          |
| **Shortlisted** / **not selected** (status menu or AI-interview decision) | Applicant                                | ✓      | **Always**, after 5 minutes (a corrected misclick sends nothing) |
| **Screening closes within a day**                                         | Applicants who haven't taken it          | ✓      | **Always**, right away                                           |
| Job closed to applications                                                | Applicants                               | ✓      | Summary                                                          |
| Suggestion (headline, connect, first post, apply, follow companies)       | The member                               | ✓      | **Never**                                                        |

Account emails (sign-in codes, interview invitations with credentials) are separate and always sent.

## How it works

```
action (like, apply, decide...)        cron, every 15 min
        │                                 │
  notifyUsers ──▶ queue "notify"          ├─ remindScreenings ──▶ notifyUsers
        │                                 └─ queueDigests ──▶ queue "digest" ──▶ sendDigest ──▶ Resend
  deliverNotifications
   • skips members who turned the group off in the app
   • skips if the action was undone meanwhile (STILL)
   • stores / groups the row, pushes it live with the badge count
   • if the type gets its own email: queue "email" with a delay
        │
  sendNotificationEmail (after the delay)
   • still this version? unread? not yet emailed? still wanted?
   • seen in the app meanwhile? dropped (unless it's a decision)
   • claim → Resend → done; a failed send releases the claim and retries
```

- `lib/notification-format.ts`: the event catalog (types, sentences, tabs). Pure.
- `lib/notification-prefs.ts`: groups, defaults, which types get their own email and after how long. Pure.
- `lib/notifications.ts`: delivery, retraction, listing, badge, emails, digest.
- `lib/notification-events.ts`: events raised from several places (mentions, status changes, screenings, reminders, page admins).
- `lib/suggestions.ts`: suggestions.
- `lib/notification-email.ts`: email templates. `lib/mailer.ts`: Resend, recipient address, unsubscribe tokens.
- `app/api/email/unsubscribe/route.ts`: unsubscribe links. `app/settings/notifications`: the settings page.

### The badge

The badge counts notifications that are new since Notifications was last opened **and** still unread. Every change
(new, grouped, deleted, read on any tab or device) pushes the fresh count over the realtime socket, so it's live
everywhere, including the tab title. After a reconnect it's recounted. The dashboard's right-hand panel shows the
newest 4 unread.

### Emails without duplication

- Right-away emails are escalation, not a copy: they wait (5–15 minutes) and are dropped if the member read the
  notification, or opened Notifications, in the meantime. Decisions about their application are the exception.
- A burst is one email: a newer actor on the same notification supersedes the queued email ("Ada and Bo applied").
- Nothing is emailed twice: `notifications.emailed_at` covers both single emails and the summary.
- The summary goes out a day (or a week) after the last one, only with what's unread, unseen, older than an hour and
  not already emailed. Job updates come first.
- The recipient address is read from Clerk when sending, and only if it's verified. D1 stores no addresses.

### Suggestions

Checked when the member opens the dashboard (after the response), never pushed to someone who's away. At most one
every 3 days, each kind at most every 30 days, none in the first day. Withdrawn as soon as the condition is gone
(they posted, so "share your first post" disappears). Off with the "Suggestions" switch. Never emailed.

## Setup

Set `RESEND_API_KEY` and `MAIL_FROM` (already used for interview invites). Without a key, nothing is sent: each email is
logged as `email not sent (no RESEND_API_KEY)`, so the whole flow can be tried locally. Unsubscribe links are signed
with a key derived from `CLERK_SECRET_KEY`, so there's no new secret. The `0027_notification_delivery` migration adds
the columns; `npm run deploy` applies it.

For one-click unsubscribe to show in Gmail, the sending domain needs SPF, DKIM and DMARC set up in Resend.

## Later

- Web push (service worker + VAPID) for when no tab is open.
- "Show fewer like this" on a notification row, feeding the same group switches.
- Per-member digest time in their time zone (today: a day after the last one).

## Sources

- [LinkedIn: Manage your notification settings](https://www.linkedin.com/help/linkedin/answer/a1378534)
- [X: About the Notifications timeline](https://help.x.com/en/managing-your-account/understanding-the-notifications-timeline), [Updating email preferences](https://help.x.com/en/managing-your-account/updating-email-preferences)
- [Indeed: Manage email notifications for candidate applications](https://sa.indeed.com/help/employers/articles/manage-email-notifications-for-candidate-applications?co=SA&hl=en), [My Jobs: managing applied jobs](https://www.indeed.com/help/job-seekers/articles/4412589551757-my-jobs-managing-applied-jobs)
- [Greenhouse: Candidate interview reminders](https://support.greenhouse.io/hc/en-us/articles/17435302491547-Candidate-interview-reminders)
- [RFC 8058: one-click unsubscribe](https://datatracker.ietf.org/doc/html/rfc8058)
- [Knock: batched notification engine](https://knock.app/blog/building-a-batched-notification-engine), [Liveblocks: notifications that encourage collaboration](https://liveblocks.io/blog/how-to-build-notifications-that-encourage-collaboration), [SuprSend: batching and digest best practices](https://docs.suprsend.com/docs/best-practises-for-batching-digest)
