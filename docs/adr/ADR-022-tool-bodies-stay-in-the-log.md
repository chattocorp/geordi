# ADR-022: What tools and turns hold stays in the log until someone opens it

**Date:** 2026-12-31

## Context

A conversation reaches the page whole, as one value of its view (ADR-009). In a long one, nine tenths of that is what tools were given and said, and the patches of turns: one of 4,700 tool calls came to 22 MB. The forge read, kept, copied and serialized all of it, and the page parsed it, to show rows that say a title. It took seconds, during which the forge answered nobody. Few people open even one of those rows.

Paging the history would also make it small. But scrolling, jumps to a message, threads and copying a conversation all work on the whole list of rows, and each would have to know of pages.

## Decision

A finished tool call in a transcript has no input, output or diff, and a turn's changes are the paths of its files and the line counts. Each names the events that hold the rest, by `seq` (`source`). A tool's title is cut to what one line can show; without a title, a summary of its input stays to name it. A tool that is still running keeps its input, so that it can be watched. The reducer makes the items so (`details.ts`), hence the projection, the first value of the view, its edits and checkpoints are all small in the same way.

When someone opens a tool call or a turn, the page asks for its details with a remote query. The forge reads the named events by primary key. It loads no transcript for that. Events never change, so an answer holds for good; a result that arrives later changes `source`, and with it the question.

Nothing on the server may expect a tool's output in a transcript. What needs it reads the details (`readDetails`), as the review of a turn does for its blobs (ADR-015), or takes it from the event as it arrives. `read_workspace` and the history given to a new session have always left tool calls out.

## Consequences

The conversation above opens with 4.6 MB instead of 22 MB, and transcripts in memory shrink alike. Opening a tool call takes one local request. With the forge away, what was not opened yet cannot be read; the row says so and offers to try again.

`source` is part of what a replay produces: a change to it needs a new checkpoint version (ADR-021). After a purge, the details are gone with the log's events.
