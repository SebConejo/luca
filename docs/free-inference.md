# Free and low-cost models for Luca

Luca's assistants need a model. If you have no Claude or ChatGPT
subscription and no API key, start here. Free offers change often, so each
entry has the date it was last checked and a link to the provider's own
page. Trust that page over this one.

To add any of these, run `luca setup --endpoint` in a terminal (in Luca
Desktop: `:first-time-user`, then "Use a free hosted model"). It asks for
the values, checks that the model answers, and saves the provider in
`~/.luca/model-providers.yml`.

## Start with Cloudflare Workers AI

Checked 2026-12-01 against
[Cloudflare's pricing page](https://developers.cloudflare.com/workers-ai/platform/pricing/).

- **What you get:** 10,000 Neurons a day on the free Workers plan. It resets
  at 00:00 UTC. When the day's allowance is used up, requests fail until
  the reset.
- **Payment card:** not needed.
- **Why this one:** a Cloudflare account is also what `luca deploy` uses, so
  one account covers both.

Steps:

1. Make an account at <https://dash.cloudflare.com/sign-up>.
2. In the dashboard, open **Workers AI**, then **Use REST API**.
3. Copy the **Account ID**. Press **Create a Workers AI API Token** and copy
   the token.
4. Run `luca setup --endpoint`, pick Cloudflare, and paste both.

Luca's default model there is `@cf/zai-org/glm-4.7-flash`. Type another
model id in the wizard to use a different one. Some Workers AI models need
a paid plan; the pricing page says which.

The endpoint is
`https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1`
([Cloudflare's OpenAI compatibility page](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/)).

## OpenRouter

One key for many models, some of them free. Make a key at
<https://openrouter.ai/keys>, then run `luca setup --endpoint` and pick
OpenRouter. The wizard's default model is `openrouter/auto`, which is paid:
type the id of a free model to stay at no cost.

## Any OpenAI-compatible endpoint

`luca setup --endpoint`, then "Another OpenAI-compatible endpoint". You
need the base URL (it ends in `/v1`), a key, and a model name.

## Lists that track free offers

These are kept by other people. We link them because they are updated more
often than this page.

- <https://freeinferencing.com/provider/cloudflare_workers_ai/>: the
  Workers AI allowance and the models it covers.
- <https://github.com/mnfst/awesome-free-llm-apis>: a community list of
  free tiers and trial credits across many providers.

## A model on your own Mac

Free, private, and offline. `luca setup --chat-model` downloads a small
model. On a Mac with Apple silicon and 16 GB of memory or more,
`luca setup --chat-model-name gemma-4-E4B-it-Q4_K_M` gets a better one. A
local model of this size is well behind a hosted one on tool use and long
tasks.
