import type { TestEvent } from "node:test/reporters";

export default async function* passedRules(events: AsyncIterable<TestEvent>) {
  for await (const event of events) {
    if (event.type !== "test:pass" || event.data.skip || event.data.todo) continue;
    const id = /^([A-Z]+-\d+) · /.exec(event.data.name)?.[1];
    if (id) yield id + "\n";
  }
}
