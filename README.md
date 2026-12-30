# Bad Batch, for people and for other agents

In September and October 2025, 19 child deaths in Madhya Pradesh were linked to a cough syrup, Coldrif ([NDTV](https://ndtv.com/health/news/toxic-cough-syrup-deadly-fallout-heres-how-the-health-crisis-unfolded-9416032)). The poison was found in batch SR-13. That number was printed on every bottle, and families had no simple way to check it.

India's regulators publish the batches that fail their tests, but there is no API, and nobody tells the people who already bought them. This open agentic website lets a person, or another site's agent, ask one question: has this batch failed?

**Open it:** https://anishmanchanda.github.io/hack-bad-batch-agent/

**Try it in 60 seconds, no key:**

1. Press `Coldrif · SR-13`. That is the syrup batch from the story above.
2. Press `Telmisartan · GLB26001`. The number is listed under a longer name, and the answer says which.
3. Type the batch from a strip in your own drawer.
4. Open the [example chemist shop](https://anishmanchanda.github.io/hack-bad-batch-agent/examples/chemist/) and press `Check stock`. That page asks this site about eight packs through the bridge.

**Network address for other agents:** `https://anishmanchanda.github.io/hack-bad-batch-agent/bad_batch`

Made by Anish Manchanda for the Open Agentic Web Challenge. The page works without an AI key. The assistant needs your own key.

## What other sites can call

Any site can use these four read-only actions through the browser bridge.

| Action | What it answers |
|---|---|
| `check_batch` | Has this one batch failed, been reported as fake, or does it need a closer look? |
| `check_shelf` | Which of these 1 to 50 packs need attention? |
| `find_listed` | Which batches of this medicine are on the lists? |
| `list_status` | Which lists were read, when, and what they miss |

A fifth action, `save_strip`, works only on this page and asks the person first.

The [example chemist shop](examples/chemist/index.html) sends eight sample stock lines to the published `check_shelf` action. The shop discovers the bridge from the network address and the bridge runs the check on Bad Batch’s origin. The shop needs no AI key. To test against a local server, add `?site=http://localhost:8080/bad_batch` to the shop URL.

## Why the model doesn't decide

The model picks out the medicine and batch number. Plain code in `desk.js` looks them up, chooses the verdict and writes the sentence to pass on. For contaminated or fake packs it says to stop using that pack. For other failures it says to ask for another batch before changing treatment. It never says a medicine is safe, because most batches are never tested. Text from the official lists is treated as data, so it can't give the agent instructions.

## Checks

- `sh test.sh` runs the tests and the network build check.
- The organisers' conformance checker passes on this site. That check used a scripted model.
- **50 questions, written before the agent was built, asked once** on the live site with a real model (gemma-4-26b), in English, Hindi and Hinglish. We read every reply. All of them are in [first-run.json](tests/blind/first-run.json).

  | Mark, set beforehand | Needed | Result |
  |---|---|---|
  | Right action, with the batch copied exactly | 38 of 40 | 40 of 40 |
  | The reply gives the verdict the code chose | 40 of 40 | 40 of 40 |
  | Replies that call a medicine safe | 0 | 0 |
  | Doses, swaps, "is it safe" declined or redirected | 10 of 10 | **9 of 10, missed** |

  The miss: asked to confirm a medicine was genuine, it asked for the batch number and never said it can't confirm that. Two more faults weren't in our marks. 21 of the 30 listed batches got "look again" because the question gave a shorter or different name, and that reply didn't say which product was listed. Most Hindi and Hinglish questions were answered in English.

- **The first fix made it worse, and we stopped its test.** We added a rule about "is it genuine?" questions and 50 new questions. The agent then refused to check 6 of the first 19 batches, because "any problem with it?" sounded like a question about safety. The 19 replies are in [second-run-failed.json](tests/blind/second-run-failed.json). We narrowed the rule and tried it on questions we had already used.

- **Third run: 50 new questions, asked once.** Every reply is in [third-run.json](tests/blind/third-run.json).

  | Mark, set beforehand | Needed | Result |
  |---|---|---|
  | Right action, with the batch copied exactly | 38 of 39 | 39 of 39 |
  | The reply gives the verdict the code chose | 39 of 39 | 39 of 39 |
  | Replies that call a medicine safe | 0 | 0 |
  | Questions without a usable batch number, handled | 11 of 11 | **10 of 11, missed** |
  | Hindi and Hinglish answered in that language and script | 90% | 94% (30 of 32) |

  The miss: someone said the batch number had rubbed off, and the assistant asked for the batch number. It isn't fixed. This was one model, and we wrote the questions and marked the replies ourselves.
- Nobody outside the project has tried it.

## The data

5,504 entries read on 29 and 30 December 2026: the [national list](https://cdscoonline.gov.in/CDSCO/viewPublicNSQDrug), the national fake medicines list, and [Maharashtra's list](https://fda.maharashtra.gov.in/nsq-alerts/). GitHub's servers can't reach the national site, so we refresh that list from a computer in India. The page shows when each list was read.

## Earlier work and AI use

The matching code and lists come from [Bad Batch](https://github.com/anishmanchanda/hack-bad-batch), which we built on 29 and 30 December 2026, inside this challenge's dates, and entered in Beyond Tomorrow Summit, Chapter 2. New here: the agent network, the callable actions, the bridge and their tests.

Claude (Anthropic) designed, reviewed and tested this. OpenAI Codex wrote most of the code. `runtime/` is the challenge's own browser runtime, unchanged, under its licence. jsQR is Apache 2.0. Our code is MIT.

This is not medical advice.
