---
type: feature
---

A repository can describe how work in it is done as a workflow in its `.geordi.yml`: steps, each with a prompt and checks. Start it in a workspace’s new Workflow tab, and Geordi sends each step’s prompt to the agent, runs the step’s checks when its turn ends, and shows you how they went before you move on. Turn on auto mode, and Geordi moves on by itself once the checks pass, and sends the agent what failed when they don’t. Add a human gate (the `approved` check) where you want to look before the work goes on: you’re notified when one waits for you, and when the workflow is finished.
