---
type: feature
---

You can now try Team Chat in Settings → Experiments. Choose Team Chat when you start a workspace to work with the agents configured in your repository’s `.geordi.yml`. Type `@` to find teammates and files in one list. Choose a teammate to add an `@name` pill where you are typing. You can address several teammates in one message. When the lead suggests a follow-up, click it to send or press Tab to edit it first. You can see direct assignments and follow-ups between teammates, even in existing chats. Each handoff shows a short summary. Expand one to read the full message. When an agent reads the team chat, it sees public messages and its own exchanges.

In new team chats, your configured agents share one worktree, so a reviewer can check a developer’s changes before they commit. The same developer and reviewer can work on several pull requests at once. Your team reuses existing members for work in this repository. It can start an agent in a separate workspace for work in another repository. Choose a worktree in their tab to switch conversations and terminals. Review comments go to the matching worktree when Geordi can identify it. Existing chats keep their worktrees and conversations.

You can answer questions from the coordinator and other team members directly in Team Chat. The sidebar’s Answer link takes you to the question. Your answer stays with the question in the chat history and goes only to the session that asked. It also resets the team’s handoff limit, so you don’t have to send a second message to continue.

Each agent keeps the same avatar in the chat, the sidebar and the list of changes. Above the message box, you see only agents who are working or waiting for your answer. If an agent works on two branches, you see two matching avatars side by side. Hover to check the branch and pull request, then select the avatar to open that conversation directly. The row disappears when everyone is idle. Progress updates appear in a thought bubble above the message box. Hover over the agent there or in Work to read the update again. If you prefer reduced motion, the avatars and bubbles stay still.

You can keep typing when you switch workspace types or start a team chat. The message box lights up while anyone on the team is working, including when a test runs in the background. Drag the divider beside the chat to set the sidebar width for both Work and Changes. Geordi remembers the width.

The Team Chat tab stays visible even when it is the only tab. Select a team member to open their conversation beside it. You can switch between Conversation and Terminal in the agent’s tab. Your draft keeps its recipients and any link to a comparison while you browse other work. If a message fails to send, you can see the error in the message box.

In Work, each card shows the agents on one worktree, even during research before the first edit. Select an avatar to open that agent’s conversation on this branch. Idle agents are dimmed. You can revisit finished research in History. When the team opens a pull request, the card groups it with the matching worktree. When two rows show the same changes, you see the file and line counts once. You can still open either row. Expand a pull request in its card to read its description and check its status. Select **Review changes** to browse files by repository section. Open one file or the combined diff in the main area while keeping the message box in reach. You can also review local changes before you open a pull request.

You can see branch changes in the checkout owner’s conversation. Work marks additional Git worktrees it finds as **Unmanaged**. You can see their paths and review matching pull requests, even if the agent never mentioned them in chat.

When a pull request has one matching worktree, you can use the action ribbon without expanding the card. If your branch is behind, **Sync** shows the incoming commit count beside the other actions. You can ask the responsible agent to fix failing checks or update the pull request, mark a draft ready for review, or merge without leaving Team Chat. When you ask an agent to act, your message appears in Team Chat with the recipient and a link to the pull request. **Sync** adds a message only when it needs an agent.

Select lines in a diff to write a comment right there. You can review several pull requests and send all your comments at once. Each agent gets only the comments addressed to them. Select the name on a comment to change who gets it.

Images stay in the chat even if you permanently delete the recipient’s workspace. Turning off the experiment keeps your existing team chats available.
