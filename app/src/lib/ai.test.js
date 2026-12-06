/* global jest, describe, it, expect, globalThis */
const buildModule = async (invoke, available = true) => {
  jest.resetModules();
  const httpsCallable = jest.fn(() => invoke);
  const functions = {};
  jest.doMock("firebase/functions", () => ({ httpsCallable }));
  jest.doMock("./firebase", () => ({ functions: available ? functions : undefined }));
  return { ...await import("./ai"), httpsCallable, functions };
};

describe("AI extraction through the Firebase gateway", () => {
  it.each([
    ["extractFromLabel", "image/jpeg", { brand: "Teste", partNumber: "QA-2048" }],
    ["extractFromAudio", "audio/webm", { text: "Procure QA-2048", intent: "SEARCH" }],
    ["extractRegistrationFromAudio", "audio/wav", { partNumber: "QA-2048" }],
    ["extractCrmInteractionFromAudio", "audio/webm", { transcript: "Enviar a cotação", tasks: [{ title: "Enviar cotação" }] }],
  ])("sends %s through the callable and reports its execution", async (entry, mimeType, output) => {
    const usage = { promptTokenCount: 8, candidatesTokenCount: 12, totalTokenCount: 20 };
    const model = "gemini-3.1-flash-lite";
    const invoke = jest.fn(async () => ({ data: { output, model, usage, runId: "qa-run-1" } }));
    const ai = await buildModule(invoke);
    const originalImage = globalThis.Image;
    // jsdom does not decode images; simulate its decode-error event.
    let image;
    globalThis.Image = class { constructor() { image = this; } };
    let result;
    try {
      const pending = ai[entry]("cWE=", mimeType);
      if (image) image.onerror();
      result = await pending;
    } finally {
      globalThis.Image = originalImage;
    }
    expect(ai.httpsCallable).toHaveBeenCalledWith(ai.functions, "runAiExtraction");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(expect.objectContaining({
      parts: [{ inlineData: { mimeType, data: "cWE=" } }],
      taskType: "client_media_extraction", json: true,
    }));
    expect(invoke.mock.calls[0][0]).not.toHaveProperty("model");
    expect(result).toMatchObject({
      ...output,
      aiModel: model,
      aiRunId: "qa-run-1",
      tokenUsage: { ...usage, calls: [{ model, source: "gateway" }] },
    });
  });

  it("does not retry provider calls when the callable rejects the request", async () => {
    const error = Object.assign(new Error("Monthly AI budget limit reached"), { code: "functions/resource-exhausted" });
    const invoke = jest.fn().mockRejectedValue(error);
    const ai = await buildModule(invoke);
    await expect(ai.extractFromAudio("cWE=")).rejects.toBe(error);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("fails closed without Firebase Functions", async () => {
    const invoke = jest.fn();
    const ai = await buildModule(invoke, false);
    await expect(ai.extractFromAudio("cWE=")).rejects.toThrow(/Firebase/);
    expect(ai.httpsCallable).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });
});
