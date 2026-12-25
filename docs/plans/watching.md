# Watching: tell your twin what to look out for, and it tells you

ยังไม่ได้สร้าง · ไปรุ่นถัดจาก 0.9.0 (เจ้าของตัดสิน 25 ธ.ค.) · มีคำถามหนึ่งข้อท้ายไฟล์

Owner, 25 Dec: "ถ้าผมบอกให้ twin เฝ้าดูอะไรบางอย่างแล้วมาแจ้งเตือนด้วย", "ต้องเช็คได้ว่ามีเรื่องอะไรที่ twin เฝ้าดูให้อยู่", "มันควรเป็น list ไม่ต้องมีรูปแต่ต้องลบได้หยุดได้". The drawings were picked the same day: the notification with a character on it, and the list.

A widget shows something each time the owner looks. A watch is quiet until something happens, then says so once. They are two things: a watch needs no page, and a widget needs no rule.

## Decided

| Question | Answer | Who |
|---|---|---|
| Where watches are seen | a tab, Watching: a list, no pictures, in the order Found, Watching, Paused | owner |
| What a row can do | pause, go on, remove with Undo, look now, change the rule in the row | owner |
| How it tells | a card with the character on it, one large number, up to two buttons, a real picture of the product when the shop has one | owner |
| Several at once | one card, "3 things happened" | owner, from the drawing |
| Adding one | words in the box open Claude with the message filled in, as on the + page; the twin writes the watch and looks once before it says it works | gamo |
| When it speaks | when the rule starts to be true, not each time it is true | gamo |
| Wrong readings | a find is read again a minute later, and only told when both agree | gamo |

## Measured before writing this (25 Dec)

Pages of shops were read in two ways: with a plain request, and in headless Chrome.

| Shop | Plain request | Chrome |
|---|---|---|
| IKEA, Nike, Nintendo | picture and price | IKEA the same; the others not tried |
| JIB | price | picture, price, stock |
| Fellow, Keychron | refused | picture, price, stock |
| Allbirds | refused | picture; the price only as text on the page |
| Power Buy | not tried | refused (a page that asks for a check) |
| Shopee | not tried | an empty page without signing in |

- So a plain request goes first, and Chrome only when it gives nothing: opening the page took 4 to 9 seconds in Chrome, 4 of them a fixed wait.
- A shop that refuses or wants a sign-in is said to be unreadable. The twin does not work around it.
- Only a front page of Lazada was opened, not a product.

## What a watch is

A source with a rule. Sources already have a schedule, a lock, a time limit, the last good value and a reason when they fail (`lib/collector.ts`, `lib/ask.ts`, `lib/child.ts`), so a watch adds no second way of fetching.

```ts
// profile/watches/gold/watch.ts, written by the twin
export default defineWatch({
  title: "Gold",
  about: "Price of 1 baht weight",
  unit: "baht",
  everyMinutes: 10,
  read: async () => ({ value: 58_500 }),
});
```

| Reads from | For |
|---|---|
| `shop: "https://…"` | a product: price, stock, name and picture from what the page says about itself (`ld+json`, `og:image`). No code |
| `ask: "…"` | anything on the internet with no address; Claude searches, at most once an hour, once a day unless told otherwise |
| `read()` | an API, a package, a server of the owner's |

The rule is data, not code, because the owner changes it in the row: `profile/watches/<name>/rule.json`.

```ts
type Rule = {
  when: { is: "under" | "over"; value: number } | { is: "becomes"; value: string } | { is: "changes" };
  everyMinutes: number;
  until: string | null;
  tell: "card" | "quiet";
  then: "go on" | "stop";
  paused: number | null;
};
```

What was read goes to `state/watches/<name>.json`: the last value and one value per look for 30 days. What was found, and whether the owner has dealt with it, goes beside the rule in `profile/watches/<name>/found.json`. `profile/` travels to the owner's other computers and `state/` does not, so each computer keeps its own history and a find dealt with on one does not come up on another.

## The card

Drawn by the web page itself, above every page and outside the frames, so an owner's page can neither fake one nor cover it.

- One shape: who says it, what happened, one large number, one line, buttons. The right side changes: a picture, a line with the limit, a ring that runs down, names of projects, bars, or nothing.
- Kinds: back in stock, cheaper, past the limit, soon, new version, not answering, a choice, cannot look any more, several, and a small line for what is not urgent. The kind decides the colour.
- The choice is a job that asks. It comes up on any page but Live, where its card is already in view.
- The character ducks and pops up on the card's edge, as it does on widgets.
- **Talk it over** opens Claude with what was found, the link and the rule. What comes from a page on the internet stands in quotes and is said not to be a request.
- It waits while the owner types, arranges or has a window open. × puts it away; the find stays under Found until a button there is pressed.
- The picture is fetched by the engine, checked (type, 2 MB at most) and served from this computer. The page loads nothing from the shop.

## With the web page closed

`sync` runs every 10 minutes by itself, so watches go on. What was found stands in the brief of the next session and comes up as a card when the page is opened. A computer that sleeps looks when it wakes, and the row says when it last looked.

## Order of work

1. **Watches and the list.** `defineWatch`, the shop reader with Chrome behind it, the rule, found once, the tab with every row action, the box, the brief line, `bun twin.ts watch`. A skill page so that a twin writes one well. Useful alone: the list shows what was found.
2. **Cards.** The ten kinds, the queue, the events `watch.found` and `watch.lost` for the owner's pages, a job that asks.

## Done when

- "Watch this and tell me when it is back" with a real product link gives a row with the right price and stock within a minute, and no code is written for it.
- A price that crosses the limit, comes back and crosses again is told twice; one that stays under it for a day is told once. One wrong reading is not told.
- Pause, go on, remove and Undo work in the list, by keyboard and on a phone, and hold after a restart.
- A shop that stops answering turns amber with the reason and since when, and says so on a card once, not each round.
- Ten finds at once make one card. A card never comes up over a word being typed.
- A product page whose name holds an order to Claude, a script or 2,000 letters is shown as text, cut, and reaches Claude only in quotes.
- Twenty watches cost close to no CPU between looks, measured.
- Empty, failed, paused and very long names, at 375, 768 and 1280, against the drawings.
- `bunx tsc --noEmit -p .` and `bun test` pass.

Size: ใหญ่. `architect` before phase 1, one reviewer on each phase.

## One question for the owner

Should a find that is set to pop up also show as a notification of the computer when the web page is closed? Recommended: yes, for those only, because tickets that open in 12 minutes are gone by the next session.
