# FDR-030: Signing in to Codex again

**Status:** Active
**Last reviewed:** 2026-12-23

## Overview

A Codex turn fails when the person is not signed in to ChatGPT: they never were, or the login expired, was revoked or could not be renewed. Some models also answer only accounts that signed in with an authorized hardware key. The person can sign in again from the failed turn and carry on in the same conversation.

## Behavior

- A Codex turn that failed for either reason offers to sign in, in the notice every failed turn has. Turns that failed before Geordi knew of this offer it too.
- Signing in opens Codex's own login in the browser of the daemon's machine. The person can cancel it. It gives up by itself after about ten minutes.
- There is one login per machine. All agents waiting for it show the same progress, and asking again while it is open opens no second one.
- Where the model wants a hardware key, the notice asks for the same account and that key. Once signed in, it says what to do if the browser did not ask for the key: sign out of ChatGPT there and choose **Sign in again**. For an ordinary login it mentions no key, and says “sign in” rather than “sign in again”: Codex does not always tell a first login from a lost one.
- A refused API key or custom model provider is an ordinary failure that says so. Signing in to ChatGPT would not mend it, and would replace the key. The same goes for usage limits, MCP servers' sign-ins and other agents.
- Team Chat's command palette offers to sign in too. While the login is open, neither the notice nor the palette offers Retry.
- Once signed in, the person chooses **Retry**. The agent continues its conversation in a new Codex process. Nothing is retried by itself.
- What the agent did nothing about yet is part of the retry, with its images: Codex may never have received it. Retrying several times before signing in repeats that request, not the retries. An agent that had begun is only told to carry on.
- Retry is there before signing in too, for someone who signed in elsewhere.
- Canceling or failing leaves the earlier login as it was. A turn that fails the same way after signing in offers to sign in again.
- While the agent has background tasks running, Retry asks the person to stop them or wait: the new process would end them.

## Design Decisions

### 1. Codex's app server does the login

**Decision:** The daemon starts the installed `codex app-server`, with the environment and home its sessions have, and asks it for a ChatGPT login (`account/login/start`). It opens the address it is given if that is `https:`. Codex receives and stores the credentials.
**Why:** `codex login` revokes the stored login before it starts, so canceling would sign out every agent. The ACP wrapper's login does nothing while there is a working login. The app server replaces the login only once the new one succeeds.
**Tradeoff:** Whether the browser asks for the hardware key is up to OpenAI's page and the browser's own session. Geordi can say that the login succeeded, not that a key was used.

### 2. The login is live data

**Decision:** The daemon holds the login's progress and tells the forge as it changes and on reconnecting (ADR-003). It is no event. The address stays in the daemon. The forge gets fixed messages for failures, never Codex's own words.
**Why:** The login runs in the daemon and survives a forge restart. An address holds one-time codes, and what a login page answers can hold private details.
**Tradeoff:** A login ends when the daemon does, and a daemon that restarted no longer knows that one succeeded. Retry works all the same. Failure messages are less specific than Codex's.

### 3. The failure is known by its words

**Decision:** `codexLoginNeeded` in `@geordi/protocol` recognises the sentences of Codex and its ACP wrapper, and says whether it takes a hardware key. The forge derives the rest from the recorded failure.
**Why:** Codex gives no code for the hardware key, and a recorded failure has only its words. Reading those covers earlier failures without a new event.
**Tradeoff:** If a sentence is reworded, the turn is an ordinary failure again until this is updated.

The wrapper turns every refusal by a model provider into “Authentication required”, also that of an API key. It does tell what Codex is signed in with, so the host words the failure differently for anything but a ChatGPT login. When a session does not open, the wrapper can hide the reason in the error's data. The host only recognises a lost login there and says “Authentication required”; the data itself, which may hold anything, goes nowhere. Refused keys recorded before that still offer to sign in.

### 4. A new process for the refused session

**Decision:** A session whose login was refused is closed when it is next told something, and started again with the same conversation ID. The daemon works this out from the session's own output, so it holds after a daemon restart. Other sessions are left alone.
**Why:** A Codex process reads its login when it starts. Closing it only then, and only that one, interrupts nobody else's work.
**Tradeoff:** Another idle session on the old login may fail once itself. It then needs only Retry if the person has signed in since.

### 5. Retry repeats what may not have been heard

**Decision:** Retry after a lost login works like resuming an interrupted turn (ADR-010): it adds what the agent did nothing about yet. Without a session, it also adds the conversation before that, and so does any other message sent instead.
**Why:** The host takes a message before Codex opens its session. Without a login that session never opens, so “carry on where you left off” would refer to nothing.
**Tradeoff:** A login lost after Codex took the message, but before it did anything, has the request in the conversation twice. If a saved session did not open and the person writes something else instead of choosing Retry, the agent does not hear the earlier request.
