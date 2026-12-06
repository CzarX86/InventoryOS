import { runAiExtraction } from "./aiGateway";

const mockGenerate = jest.fn();
const mockModel = jest.fn(() => ({ generateContent: mockGenerate }));
const mockSave = jest.fn(async (record: object) => ({ ...record, id: "qa-run" }));
const mockUpdate = jest.fn();
const mockBudget = jest.fn();
jest.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: jest.fn(() => ({ getGenerativeModel: mockModel })),
}));
jest.mock("./aiRuns", () => ({
  ...jest.requireActual("./aiRuns"),
  saveAiRun: (record: object) => mockSave(record),
  updateAiRun: (...args: unknown[]) => mockUpdate(...args),
}));
jest.mock("./finops", () => ({ checkAiBudget: () => mockBudget() }));
jest.mock("./lib/audit", () => ({ logAudit: jest.fn() }));
jest.mock("./lib/logger", () => ({
  createLogger: () => ({ info: jest.fn(), error: jest.fn(), getCorrelationId: () => "test" }),
}));

const approved = { uid: "qa-user", token: { accessApproved: true, workspaceId: "qa" } };
const invoke = (data: object, auth?: object) => runAiExtraction.run({ data, auth } as any);

describe("runAiExtraction callable with mocked provider and ledger persistence", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-placeholder";
    mockBudget.mockResolvedValue({ exceeded: false });
  });
  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  it.each([
    ["image/jpeg", "gemini-2.0-flash", { partNumber: "QA-2048" }, 0.000006],
    ["audio/webm", undefined, { transcript: "Enviar a cotação QA-2048" }, 0.000008],
  ])("routes %s to a supported model, returns structured output and records cost", async (mimeType, model, output, actualCostUsd) => {
    mockGenerate.mockResolvedValue({ response: {
      text: () => JSON.stringify(output),
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1, thoughtsTokenCount: 1, totalTokenCount: 12 },
    } });
    const part = { inlineData: { mimeType, data: "cWE=" } };
    const result = await invoke({ prompt: "Extraia QA-2048", model, parts: [part] }, approved);
    expect(mockModel).toHaveBeenCalledWith({
      model: "gemini-3.1-flash-lite",
      generationConfig: { responseMimeType: "application/json" },
    }, { apiVersion: "v1beta" });
    expect(mockGenerate).toHaveBeenCalledWith(["Extraia QA-2048", part]);
    expect(result).toMatchObject({ output, model: "gemini-3.1-flash-lite", runId: "qa-run", actualCostUsd });
    expect(mockUpdate).toHaveBeenLastCalledWith("qa-run", expect.objectContaining({ status: "completed", actualCostUsd }));
  });

  it("never calls the provider without approved access or after the budget limit", async () => {
    await expect(invoke({ prompt: "QA" })).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(invoke({ prompt: "QA" }, { uid: "pending", token: {} })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(invoke({ prompt: "QA", model: "gemini-not-in-catalog" }, approved)).rejects.toMatchObject({ code: "invalid-argument" });
    mockBudget.mockResolvedValue({ exceeded: true, limit: 10, currentCost: 10 });
    await expect(invoke({ prompt: "QA" }, approved)).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it("rejects a successful SDK response without structured output", async () => {
    mockGenerate.mockResolvedValue({ response: { text: () => "not JSON" } });
    await expect(invoke({ prompt: "QA" }, approved)).rejects.toMatchObject({ code: "data-loss" });
  });
});
