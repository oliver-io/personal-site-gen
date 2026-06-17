# Site Generator

A loop and process orchestration prompt for Claude Code to assemble and deploy a website in a single shot.

Creates a full stack application with a single loop, deployed to AWS, with a backend counting hits.

# Stack

HTML website, Cloudfront backed by S3, Lambda talking to Redis.

## Why Backend?

Just to show off that this is a pattern you could use for any complex API.  This one is mildly trivial, but does have the bones to something much bigger.

# Entrypoint Prompt

```markdown prompt.md
Examine @LOOP.md in entirety.  Reason about its purpose.  Understand that we will use that document to build out a set of task documents.

Ultrathink through the tasks at hand.  Reason about how you can act as a high-level orchestrator, first assembling the documents, then stewarding sub-agents through their execution and verification.

Our intent is to implement and deploy the code through an iterative, looping structure that completes when finished.

Remember to follow all the instructions surrounding verification and test-driven development.

Now, set up each architectural step document, making sure to use high-level, clear, instructional language and not prescribe code-level solutions.  The documents should be clear, architectural in purpose, and only explain the criteria and purpose of the tasks at hand.
```

```markdown goal.md
/goal loop, using the process established in @LOOP.md, to complete the project.  Use `docs/_task.md` as a scratchpad to contain ongoing work between executions of independent steps, to note the structure of ongoing workstreams.  Mark down our current state of the project inside that document when we have critical, stateful updates so that we do not lose context.

Do not commit any code, as I will inspect and commit at the end.
```