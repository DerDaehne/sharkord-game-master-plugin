import { expect, test } from "bun:test";
import { createWriteQueue } from "./write-queue";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

test("tasks with the same key run one after another", async () => {
  const queue = createWriteQueue();
  const order: string[] = [];
  const task = (name: string) => async () => {
    order.push(`${name} start`);
    await tick();
    order.push(`${name} end`);
  };

  await Promise.all([queue.run(7, task("a")), queue.run(7, task("b"))]);

  expect(order).toEqual(["a start", "a end", "b start", "b end"]);
});

test("a failed task rejects for its caller and does not block the next one", async () => {
  const queue = createWriteQueue();

  const failed = queue.run(7, async () => {
    throw new Error("boom");
  });
  const next = queue.run(7, async () => "ran");

  await expect(failed).rejects.toThrow("boom");
  expect(await next).toBe("ran");
});

test("the queue forgets a key once its tasks are done", async () => {
  const queue = createWriteQueue();
  expect(queue.pendingKeys()).toBe(0);

  const running = queue.run(7, async () => {
    await tick();
    throw new Error("boom");
  });
  expect(queue.pendingKeys()).toBe(1);
  await running.catch(() => {});
  await tick();

  expect(queue.pendingKeys()).toBe(0);
});

test("settle waits for running tasks, failed ones included", async () => {
  const queue = createWriteQueue();
  let finished = false;
  queue
    .run(7, async () => {
      await tick();
      finished = true;
      throw new Error("boom");
    })
    .catch(() => {});

  await queue.settle();

  expect(finished).toBe(true);
});
