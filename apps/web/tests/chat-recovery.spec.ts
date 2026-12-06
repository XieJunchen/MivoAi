import { expect, test, type Page } from "@playwright/test";

async function openRecoveringAgent(page: Page) {
  const state = {
    active: true,
    content: "画布卡片已保存，正在核对结果。",
    canvasReads: 0,
    historyReads: 0,
    interrupts: 0,
    submissions: 0,
    failNextRead: false,
    toolCompleted: false,
    historyDelay: 0,
    streamError: false,
  };
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("mivo-drama-project", "recovery-project");
    localStorage.setItem("mivo-drama-agent:recovery-project:workspace", "recovery-chat");
    localStorage.setItem("mivo-drama-agent:other-project:workspace", "other-chat");
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body: unknown = [];
    if (path === "/api/status") {
      body = { status: "ok", app_server: { running: true, authenticated: true } };
    } else if (path === "/api/models") {
      body = [{
        id: "codex-local-default", providerId: "codex_local", name: "本地 Codex Agent",
        configured: true, capabilities: ["text"], integrationStatus: "ready",
      }];
    } else if (path === "/api/preferences") {
      body = { defaultTextModelId: "codex-local-default" };
    } else if (path === "/api/drama/projects") {
      body = ["recovery-project", "other-project"].map((id) => ({
        id, title: id === "recovery-project" ? "会话刷新恢复" : "另一个项目",
        idea: "刷新期间继续完成画布创作",
        format: "short", visualStyle: "电影写实", status: "draft", activeStage: "brief",
        workspace: null, stages: [], createdAt: "2026-12-06", updatedAt: "2026-12-06",
      }));
    } else if (path.endsWith("/canvas")) {
      state.canvasReads++;
      body = {
        version: 1, revision: state.toolCompleted ? 1 : 0,
        nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 },
      };
    } else if (path.endsWith("/interrupt")) {
      state.interrupts++;
      state.active = false;
      body = { status: "interrupt_requested" };
    } else if (path.endsWith("/messages") && request.method() === "POST") {
      state.submissions++;
      await route.fulfill({
        contentType: "text/event-stream",
        body: [
          { type: "meta", assistantMessageId: "next-answer" },
          state.streamError
            ? { type: "error", message: "模型暂时不可用，请稍后重试。" }
            : { type: "delta", text: "下一步已收到。" },
          { type: "done", status: "completed" },
        ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
      });
      return;
    } else if (path.endsWith("/messages")) {
      if (path.includes("other-chat")) {
        await route.fulfill({ json: {
          active: false, cursor: null,
          messages: [{ id: "other-answer", role: "assistant", content: "另一个项目的回复。", status: "done" }],
        } });
        return;
      }
      state.historyReads++;
      if (state.historyDelay) {
        await new Promise((resolve) => setTimeout(resolve, state.historyDelay));
      }
      if (state.failNextRead) {
        state.failNextRead = false;
        await route.fulfill({ status: 503, json: { detail: "暂时断开" } });
        return;
      }
      body = {
        active: state.active,
        cursor: null,
        messages: [
          { id: "request", role: "user", content: "创建人物五视图卡片", status: "done" },
          {
            id: "answer", role: "assistant", content: state.content,
            status: state.active ? "streaming" : "done",
            reasoning: "检查最新画布修订号。",
            toolCalls: state.toolCompleted ? [{
              id: "canvas-save", name: "zaojing_update_drama_canvas", status: "completed",
            }] : [],
          },
        ],
      };
    }
    await route.fulfill({ json: body });
  });
  await page.goto(`${process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000"}/drama`);
  await showAgent(page);
  return { state, errors };
}

async function showAgent(page: Page) {
  await page.locator(".drama-editor-agent").waitFor({ state: "attached" });
  if (!(await page.getByRole("textbox", { name: "短剧 Agent 指令" }).isVisible())) {
    await page.getByRole("button", { name: "Agent", exact: true }).click();
  }
  await expect(page.getByRole("button", { name: "停止回复", exact: true })).toBeVisible();
}

for (const width of [1440, 390]) {
  test(`refresh restores ongoing replies and releases the composer at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const { state, errors } = await openRecoveringAgent(page);
    await page.reload();
    await showAgent(page);
    await expect(page.getByText("此会话仍在回复，请稍后刷新会话。")).toHaveCount(0);
    const input = page.getByRole("textbox", { name: "短剧 Agent 指令" });
    await input.fill("继续整理下一步");
    await page.getByRole("button", { name: "思考过程" }).click();
    state.content = "人物五视图卡片已创建，正在确认保存。";
    state.toolCompleted = true;
    const previousCanvasReads = state.canvasReads;
    await expect(page.locator(".mv-message.assistant .mv-markdown")).toHaveText(state.content);
    await expect.poll(() => state.canvasReads).toBeGreaterThan(previousCanvasReads);
    await expect(page.locator(".mv-reasoning pre")).toBeVisible();
    await expect(input).toHaveValue("继续整理下一步");
    expect(state.submissions).toBe(0);

    state.active = false;
    state.content = "人物五视图卡片已完成保存。";
    await expect(page.getByRole("button", { name: "发送指令", exact: true })).toBeEnabled();
    await expect(page.locator(".mv-message.assistant .mv-markdown")).toHaveText(state.content);
    await expect(page.locator(".mv-message.assistant header")).toContainText("已完成");
    await expect(page.getByRole("button", { name: "停止回复", exact: true })).toHaveCount(0);
    const completedReads = state.historyReads;
    await page.waitForTimeout(1200);
    expect(state.historyReads).toBe(completedReads);
    await page.screenshot({ path: testInfo.outputPath(`recovered-${width}.png`) });
    await page.getByRole("button", { name: "发送指令", exact: true }).click();
    await expect(page.locator(".mv-message.assistant .mv-markdown").last()).toHaveText("下一步已收到。");
    expect(state.submissions).toBe(1);
    expect(errors).toEqual([]);
    expect(await page.locator("nextjs-portal").evaluateAll((portals) =>
      portals.some((portal) => portal.shadowRoot?.querySelector("[data-nextjs-dialog-overlay]")),
    )).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("a restored reply retries synchronization and remains interruptible", async ({ page }) => {
  const { state, errors } = await openRecoveringAgent(page);
  state.failNextRead = true;
  await expect(page.getByText("连接中断，正在重新同步回复…")).toBeVisible();
  state.content = "连接恢复后继续处理画布。";
  await expect(page.locator(".mv-message.assistant .mv-markdown")).toHaveText(state.content);
  await expect(page.getByText("连接中断，正在重新同步回复…")).toHaveCount(0);
  await page.getByRole("button", { name: "停止回复", exact: true }).click();
  await expect(page.getByRole("button", { name: "发送指令", exact: true })).toBeVisible();
  expect(state.interrupts).toBe(1);
  expect(state.submissions).toBe(0);
  expect(errors).toEqual([]);
});

test("switching projects ignores late history from the previous reply", async ({ page }) => {
  const { state, errors } = await openRecoveringAgent(page);
  state.historyDelay = 600;
  const previousReads = state.historyReads;
  await expect.poll(() => state.historyReads).toBeGreaterThan(previousReads);
  await page.getByRole("combobox", { name: "切换短剧项目" }).selectOption("other-project");
  await expect(page.locator(".mv-message.assistant .mv-markdown")).toHaveText("另一个项目的回复。");
  await page.getByRole("textbox", { name: "短剧 Agent 指令" }).fill("另一个项目的指令");
  await page.waitForTimeout(1200);
  await expect(page.locator(".mv-message.assistant .mv-markdown")).toHaveText("另一个项目的回复。");
  await expect(page.getByRole("button", { name: "发送指令", exact: true })).toBeEnabled();
  expect(state.interrupts).toBe(0);
  expect(state.submissions).toBe(0);
  expect(errors).toEqual([]);
});

test("an explicit server failure keeps its actionable error message", async ({ page }) => {
  const { state, errors } = await openRecoveringAgent(page);
  state.active = false;
  await expect(page.getByRole("button", { name: "发送指令", exact: true })).toBeVisible();
  state.streamError = true;
  await page.getByRole("textbox", { name: "短剧 Agent 指令" }).fill("下一步");
  await page.getByRole("button", { name: "发送指令", exact: true }).click();
  await expect(page.locator(".drama-agent-input [role=status]")).toHaveText("模型暂时不可用，请稍后重试。");
  await expect(page.locator(".mv-message.assistant .mv-markdown").last()).toHaveText("模型暂时不可用，请稍后重试。");
  await expect(page.getByRole("button", { name: "停止回复", exact: true })).toHaveCount(0);
  expect(state.submissions).toBe(1);
  expect(errors).toEqual([]);
});
