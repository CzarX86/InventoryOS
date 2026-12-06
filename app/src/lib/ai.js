/* global Image, document */
import { httpsCallable } from "firebase/functions";
import { normalizeUsageMetadata } from "./audit";
import { functions as firebaseFunctions } from "./firebase";

// Utility to resize image to save tokens and improve performance
const resizeImage = async (base64Str, maxWidth = 1024) => {
  if (typeof window === "undefined") return base64Str; // Skip if SSR
  
  return new Promise((resolve) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${base64Str}`;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxWidth) {
          height *= maxWidth / width;
          width = maxWidth;
        }
      } else {
        if (height > maxWidth) {
          width *= maxWidth / height;
          height = maxWidth;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      
      const resizedBase64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
      resolve(resizedBase64);
    };
    img.onerror = () => resolve(base64Str);
  });
};

/**
 * All browser AI requests go through the authenticated, budgeted gateway.
 */
export async function generateStructuredOutput(prompt, modelName, parts = [], options = {}) {
  if (!firebaseFunctions) throw new Error("Gateway de IA do Firebase indisponível.");
  const runAiExtraction = httpsCallable(firebaseFunctions, "runAiExtraction");
  const { data } = await runAiExtraction({
    prompt,
    ...(modelName ? { model: modelName } : {}),
    parts,
    json: options.json !== false,
    useSearch: options.useSearch === true,
    taskType: options.taskType || "client_ai_extraction",
  });
  return {
    output: data.output,
    usage: normalizeUsageMetadata(data.usage),
    model: data.model,
    runId: data.runId || null,
    actualCostUsd: data.actualCostUsd ?? null,
  };
}

async function extractMedia(prompt, media) {
  const { output, usage, model, runId } = await generateStructuredOutput(prompt, undefined, [media], {
    taskType: "client_media_extraction",
  });
  if (!output || typeof output !== "object" || Array.isArray(output) || "rawOutput" in output) {
    throw new Error("A IA não retornou dados estruturados. Tente novamente.");
  }
  return {
    ...output,
    tokenUsage: { ...usage, calls: [{ model, source: "gateway", step: "generateContent", usage }] },
    aiModel: model,
    aiRunId: runId,
  };
}

export async function extractFromLabel(base64Image) {
  const optimizedImage = await resizeImage(base64Image);
  const prompt = `Analise esta etiqueta industrial e retorne JSON: type, brand, model, partNumber, specifications.`;
  const imageData = { inlineData: { data: optimizedImage, mimeType: "image/jpeg" } };
  return extractMedia(prompt, imageData);
}

export async function extractFromAudio(base64Audio, mimeType = "audio/webm") {
  const prompt = `Transcreva e identifique intenção (SEARCH/ADD) em JSON: { text, intent }.`;
  const audioData = { inlineData: { data: base64Audio, mimeType } };
  return extractMedia(prompt, audioData);
}

export async function extractRegistrationFromAudio(base64Audio, mimeType = "audio/webm") {
  const prompt = `Extraia informações de equipamento industrial em JSON: type, brand, model, partNumber, specifications.`;
  const audioData = { inlineData: { data: base64Audio, mimeType } };
  return extractMedia(prompt, audioData);
}

export async function extractCrmInteractionFromAudio(base64Audio, mimeType = "audio/webm", context = {}) {
  const prompt = `
Você é um assistente de CRM industrial. Transcreva o áudio em português do Brasil e extraia apenas informações explicitamente mencionadas na conversa. Não invente dados e não preencha campos por inferência. Retorne somente JSON válido neste formato:
{
  "transcript": "transcrição integral ou vazia",
  "summary": "resumo objetivo da interação",
  "nextContactAt": "data ISO 8601 se uma data ou prazo for mencionado, senão null",
  "contactUpdates": {
    "role": "função mencionada ou null",
    "sector": "setor mencionado ou null",
    "locality": "cidade/UF mencionada ou null",
    "email": "e-mail mencionado ou null",
    "phoneNumber": "telefone mencionado ou null",
    "notesAppend": "observação relevante que deve ser acrescentada ou null"
  },
  "opportunities": [{ "title": "título", "summary": "contexto", "stage": "etapa ou null" }],
  "tasks": [{ "title": "tarefa", "summary": "contexto", "dueAt": "data ISO 8601 ou null" }],
  "equipmentLinks": [{ "relationType": "interest ou installed", "equipmentType": "tipo ou null", "brand": "marca ou null", "model": "modelo ou null", "summary": "contexto ou null" }],
  "confidence": 0
}

Contexto do contato para desambiguar nomes, sem repetir nem alterar os dados sem confirmação:
${JSON.stringify({
  referenceDateTime: new Date().toISOString(),
  contactName: context.contactName || null,
  companyName: context.companyName || null,
  role: context.role || null,
  sector: context.sector || null,
})}
`.trim();
  const audioData = { inlineData: { data: base64Audio, mimeType } };
  return extractMedia(prompt, audioData);
}
