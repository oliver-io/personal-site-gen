# TASK LOOP INSTRUCTIONS

we are generating a fully functional full-stack website in a single shot.  in order to do it, we'll follow a simple loop:

1) identify the current set of work to do (`_tasks.md`)
2) research our current task -- ultrathink
3) perform a well isolated unit of work
4) document what we have done and make sure to keep our documents in synch as living charters for the project (`_docs/todo/...`) and keep our scratchpad (`_tasks.md`) useful.


Below, a description of the phases on which we will loop.  Before we begin, follow instructions to split each of the relevant phases into its own task document, tracking it in our top-level scratchpad.

After understanding the entire project, dispatch sub-agents, monitor their progress, and continue this loop until each item is complete.

You are operating fully autonomously.  We are complete when we have a fully-tested deployable artifact that we can observe working locally, and it matches the design spec.


```PROJECT.md

# Architecture

> Simple architecture.  An HTML directory, runnable locally with Bun, deployed remotely in S3, fronted by CloudFront, and a lambda that is invoked by loading clients.  

## HTML
The HTML is a personal dev page.  The landing page explains/introduces the site, and has the most recent blog post embedded below, as a smaller area abridging the post, which is clickable to go to the full post.

At the top of the page, a classic "hit counter" is displayed.  We hydrate it by asynchronously reaching out to increment the hit-counter ourselves, the response for which gives us the current value.

On the left, a side-panel directory brings you to the "about me" page, the "blog" page (index of the blog posts), and a "contact" page.

## S3
In S3, we store all of our HTML document structure in the same way that we load it locally.  We essentially just put our HTML documents in S3 and let Cloudfront hydrate and cache the page-loads at the edge.  Nothing fancy. `index.html` and other pages, as static HTML.

### Lifecycle and Security
The directory structure should not be enumerable to the public internet on S3, or be mutable.  We must make sure that unauthenticated, anonymous users cannot see anything in the bucket at all, as they will always go through CloudFront to get the documents.  In order to redeploy new content, we will simply alter the S3 bucket.

The same "everything goes through CloudFront" rule applies to the counter Lambda: its Function URL is technically on the public internet, so CloudFront should inject a shared secret header that the Lambda checks, and anyone hitting the Function URL directly (without coming through CloudFront) gets turned away.

## CloudFront
Cloudfront should be configured such that our primary domain `oliver-io.dev` resolves to the index page in our bucket.  Cloudfront should have permissions to read from S3.

## Lambda
the lambda reaches out to Redis to increment a hit-counter atomically.  Nothing special.  Fails gracefully if our service layer is down.

In AWS, "Redis" means ElastiCache Serverless (Valkey) -- close enough, and nothing to babysit.  Package the lambda itself as a Bun-native Docker image (oven/bun plus a tiny Runtime API loop, pushed to ECR) so we have all of Bun's built-ins -- notably its Redis client -- in production by default.  No Node shims, no hand-rolled protocol clients.

### Uniqueness
We don't want repeat page-loads pumping the number.  When a user loads the page, fingerprint their browser and send it along to the backend, combining it with their observed IP address, and use a `Bloom Filter` to check whether or not that fingerprint-user has already incremented.  Only count them once.  In theory this prevents us from incrementing the counter on repetitive page-loads without relying on any local state, and gives us a good idea of unique visitors too.

## Content
we store our content in `markdown` files.  We need to build in a transliteration layer that deals with markdown links and translates them to HTML links such that in-content navigation works.  Then, we need to build a light renderer for markdown into our desired blog post style.  We can pull in a markdown parser to do this, but we should custom-render the content rather than  using a markdown rendering framework.  This should occur in the bun build stages, when we actually turn our HTML and typescript into runnable plain static HTML.

# Phase 1

> Set up project and testing

1) set up our Bun project, natively using Typescript and HTML and all Bun built-ins
2) set up a framework/harness for automated tests.  For our automated tests, we should use `bun:test` and a very strict integration-test philosophy, i.e.
 > focus entirely on integration tests that fully establish a working application and inject web requests into it and measure behavior
 > avoid mocking anything, instead prefer to use spies and assert interior behavior where necessary
 > mock only truly third-party external dependencies that have no local test implementation to rely on
 > use an exhaustive happy-path and sad-test pattern, in which we not only test expected behavior, but assert expected errors to occur
 > test behavior, not implementations
 > measure behavior by final results, not assertions about interior behavior
3) Set up redis locally with Docker such that we can actually test our lambda-level code in the future
4) Set up one failing test, that tries to invoke the HTTP api to the lambda (does not exist).  This is the end of phase 1, once we have a test that fails for the proper reason (we have not implemented anything yet).


# Phase 2

1) Set up our tests.  We should exhaustively test our:
 > the ability of a stand-in local Bun Testing server to server our HTML index
 > page for rendering errors and etc as we request the main page 
 > ability to retrieve the current hit count, 
 > ability to observe the hit-count climbing upon a secondary invocation
 > the ability of page navigation along the HTML index structure
2) We should observe all our tests failing, except perhaps the ones just checking for content served.
3) Double check our tests.  Rectify against the implementation.  Make sure we are following the testing strategy and that our tests are behavioral, flexible, and cover the important logical branches.

# Phase 3

Test-driven development.  Use a TDD mindset.  We rely on tests as living specs, and we make the implementation that fulfills them.  If we need to address tests that are improper, it is allowed, but only after thinking through whether or not we are violating the TDD philosophy.

1) Implement the spec for all backend development
2) Implement the spec for all frontend development
 > Look at `docs/title.png` and `./docs/blog.png`  Continue refining until our implementation resembles the shown concept images for the display.  Refine the CSS carefully to create a curated, tech-forward, subtle but understatedly beautiful design.  Use dark-mode designs, subtle touches with color only where appropriate, and avoid flamboyance in design.
 > Make sure to think carefully about the design and make it feel professional, adding the required features that make an HTML website correct (meta tags, button hover effects, etc).
 > Render the site locally and take screenshots with playwright to iterate
 > Make sure our pages are mobile-responsive and look good in different sizes
 > On mobile, where everything stacks, make sure the personal-info widget doesn't read as just another post card -- differentiate it with some professional CSS touches
 > Double check that our implementation roughly lines up with the shown designs
 > Make sure when embedded, our main page and blog posts have good-looking and appropriate meta tags such that they have nice previews
 > Make sure we reference `docs/copy.md` to see what specific verbiage to use on the site.  Do not invent any verbiage of your own.  If there is copy in a piece of the concept art that we don't have anywhere (i.e., written prose), do not include it in the final realized version at all.  Avoid making anything up and stick to the specified copy.
3) Execute tests to make sure we can render our site as expected and that the backend works as expected
4) Remediate until our tests pass and we have a fully proven production-grade implementation with full coverage
 > Add tests as necessary as we create the implementation and discover new surface areas worthy of test coverage

# Phase 4

Smoke-test.  Load everything locally.  Make sure even though the tests pass, it also looks like we can deploy the app successfully according to spec.

# Phase 5

Write the Infrastructure as Code to deploy our code as described.  Double-check all our rationale.

**Note**: Our domain (oliver-io.dev), not configurable in Pulumi, is already purchased and configured in Route53.  Use the AWSCLI to retrieve the relevant records that we need to configure against the domain.

1) Use Pulumi
2) For any need to build our code to a lower compat. target than Bun, use Bun to build
3) Once we have a good-looking IaC setup, we can attempt deployment and test.

# Phase 6

Run our deployment code.  Observe for failures.  Once completed, inspect the state of AWS with the AWS CLI to double-check that we have the expected outcomes.

# Phase 7

Real test.  Use CURL / local tooling to fetch our site content.  Make sure it loads.  Make sure we can navigate as expected along the paths that the HTML will use when we click on links (about, blog, contact, etc).

# Phase 8

Clean up.  Document.  Refactor.

# Phase 9

Lock in.  Double check all our work.

# Phase 10

Go and obliterate any identifying information that remains in our session documents; account IDs, any IP addresses, leakage about the AWS account details beyond the IaC itself, et cetera.  Make sure this is safe to push to GitHub as an example of how we generated all the code.
```

# CAVEATS

Don't update the `README.md`.  Instead create a `PROJECT.md` indexing how it works.

# INSTRUCTIONS

Create a folder, `docs/todo`.  Create a document `docs/todo/_tasks.md`.  Then, create a document `docs/todo/1_phase.md`, `docs/todo/2_phase.md`, et cetera so on and so forth.

Then, iterate step by step, looking at each phase.  Fully think through the implications, and the real work.  Consider any work that is un-documented but necessary to spec out.

Fully flesh out the document for each phase, making certain we have an actable architectural plan.  Make sure we do not over-specify.  Do not write code in these plans.

These plans are architectural guidance documentation only.  They only encode the concepts, ideas, plans, and guardrails for each step.  We do not want to write code in these documents.

We can suggest psuedo-code solutions if necessary and appropriate but we should keep these documents at a high-level, and something that once written, can be acted on by another developer.

Use `docs/todo/_tasks.md` as a working scratchpad of memory.  Put all ruminations and current thought inside of it.  Use it to make sure that we keep a coherent solid context throughout the course of multiple agentic actions.

You are currently engaged in an exercise to demonstrate the power of agentic loops in a well-specified environment, so make sure to impress.