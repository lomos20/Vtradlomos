import crypto from 'crypto';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import {db, logServerError} from '../db/database.ts';
import {
  AISynthesis,
  MT5ComparisonResult,
  NewsItem,
  QuantitativePacket,
} from '../../shared/types.ts';
import {registerForecastFromSynthesis} from './forecast_engine.ts';

function buildPromptPayload(
  packet: QuantitativePacket,
  news: NewsItem[],
  mt5: MT5ComparisonResult
): string {
  const relevantNews = news
    .filter((n) => n.affectedAssets.includes(packet.symbol) && !n.isStale)
    .slice(0, 4)
    .map((n) => ({
      title: n.title,
      source: n.source,
      publishedAtUtc: new Date(n.publishedAt * 1000).toISOString(),
      verificationStatus: n.verificationStatus,
    }));

  const payload = {
    instrument: packet.symbol,
    unitePrincipale: packet.timeframe,
    qualiteDonnees: {
      statut: packet.quality.streamStatus,
      source: packet.quality.primarySource,
      estObsolete: packet.quality.isStale,
      bougiesCloturees: packet.quality.closedCandleCount,
      avertissements: packet.quality.warnings,
    },
    derniereBougieCloturee: packet.lastClosedCandle,
    indicateursCalcules: packet.indicators,
    structureMarche: {
      tendance: packet.structure.trend,
      tag: packet.structure.structureTag,
      momentum: packet.structure.momentumState,
      volatilite: packet.structure.volatilityRegime,
      supports: packet.structure.supports,
      resistances: packet.structure.resistances,
      signaux: packet.structure.patterns,
    },
    concordanceMultiUnites: {
      scoreGlobal: packet.globalConcordanceScore,
      unitesConcordantes: packet.concordantTimeframes,
      unitesDivergentes: packet.divergentTimeframes,
      resumeParUnite: packet.multiTimeframe,
    },
    scenariosQuantitatifs: {
      haussier: packet.bullishScenario,
      baissier: packet.bearishScenario,
    },
    comparaisonMT5: {
      connecte: mt5.connected,
      statut: mt5.statusLabel,
      ecartPrix: mt5.priceSpread,
      ecartTempsSec: mt5.timeDeltaSeconds,
    },
    actualitesVerifiees: relevantNews,
  };

  return JSON.stringify(payload);
}

const SYSTEM_INSTRUCTION = `Tu es le moteur de synthèse et d'interprétation de LomsTrade AI (analyse uniquement, aucune exécution d'ordre).
Règles strictes :
1. N'invente JAMAIS de prix, d'indicateurs, de niveaux ou d'actualités. Utilise UNIQUEMENT les valeurs chiffrées du paquet JSON fourni.
2. Si les données sont obsolètes (estObsolete=true) ou insuffisantes, la décision doit être ATTENDRE ou NEUTRE et les niveaux doivent indiquer "non activée".
3. Le score de confiance structurelle (0-100) est un score de concordance technique/fondamentale, JAMAIS une probabilité de gain.
4. Reprends les niveaux calculés du scénario retenu (entrée, Stop Loss, TP1..TPn) sans inventer de TP7 si seuls TP1..TP3 sont fournis.
5. Réponds en français professionnel, concis et structuré.`;

interface RawAIStructured {
  decision: 'HAUSSE' | 'BAISSE' | 'ATTENDRE' | 'NEUTRE';
  confianceStructurelle: number;
  confianceExplication: string;
  tendance: string;
  convergence: string;
  entree: string;
  stopLoss: string;
  tps: Array<{label: string; price: string; rMultiple: string}>;
  confirmation: string;
  invalidation: string;
  risque: string;
  fondamental: string;
  rapportDetaille: string;
}

async function callOpenAIServerSide(userContent: string): Promise<{model: string; data: RawAIStructured}> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY not configured');
  }
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'lomstrade_synthesis',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: [
              'decision',
              'confianceStructurelle',
              'confianceExplication',
              'tendance',
              'convergence',
              'entree',
              'stopLoss',
              'tps',
              'confirmation',
              'invalidation',
              'risque',
              'fondamental',
              'rapportDetaille',
            ],
            properties: {
              decision: {type: 'string', enum: ['HAUSSE', 'BAISSE', 'ATTENDRE', 'NEUTRE']},
              confianceStructurelle: {type: 'integer'},
              confianceExplication: {type: 'string'},
              tendance: {type: 'string'},
              convergence: {type: 'string'},
              entree: {type: 'string'},
              stopLoss: {type: 'string'},
              tps: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['label', 'price', 'rMultiple'],
                  properties: {
                    label: {type: 'string'},
                    price: {type: 'string'},
                    rMultiple: {type: 'string'},
                  },
                },
              },
              confirmation: {type: 'string'},
              invalidation: {type: 'string'},
              risque: {type: 'string'},
              fondamental: {type: 'string'},
              rapportDetaille: {type: 'string'},
            },
          },
        },
      },
      messages: [
        {role: 'system', content: SYSTEM_INSTRUCTION},
        {role: 'user', content: `Analyse ce paquet quantitatif multi-unités :\n${userContent}`},
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{message?: {content?: string}}>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error('OpenAI empty response');
  return {model, data: JSON.parse(content) as RawAIStructured};
}

async function callGeminiServerSide(userContent: string): Promise<{model: string; data: RawAIStructured}> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY non configurée côté serveur');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const model = 'gemini-4-hydrogen';
  let lastErr: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: `Analyse ce paquet quantitatif multi-unités et produis la fiche synthèse structurée :\n${userContent}`,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            required: [
              'decision',
              'confianceStructurelle',
              'confianceExplication',
              'tendance',
              'convergence',
              'entree',
              'stopLoss',
              'tps',
              'confirmation',
              'invalidation',
              'risque',
              'fondamental',
              'rapportDetaille',
            ],
            properties: {
              decision: {type: Type.STRING, enum: ['HAUSSE', 'BAISSE', 'ATTENDRE', 'NEUTRE']},
              confianceStructurelle: {type: Type.INTEGER},
              confianceExplication: {type: Type.STRING},
              tendance: {type: Type.STRING},
              convergence: {type: Type.STRING},
              entree: {type: Type.STRING},
              stopLoss: {type: Type.STRING},
              tps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  required: ['label', 'price', 'rMultiple'],
                  properties: {
                    label: {type: Type.STRING},
                    price: {type: Type.STRING},
                    rMultiple: {type: Type.STRING},
                  },
                },
              },
              confirmation: {type: Type.STRING},
              invalidation: {type: Type.STRING},
              risque: {type: Type.STRING},
              fondamental: {type: Type.STRING},
              rapportDetaille: {type: Type.STRING},
            },
          },
        },
      });

      const text = response.text?.trim();
      if (!text) {
        throw new Error('Réponse vide du moteur IA');
      }
      return {model, data: JSON.parse(text) as RawAIStructured};
    } catch (err) {
      lastErr = err as Error;
      const msg = lastErr.message || '';
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429');
      if (isTransient && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr || new Error('Moteur IA indisponible');
}

export async function runAIInterpretation(
  packet: QuantitativePacket,
  news: NewsItem[],
  mt5: MT5ComparisonResult
): Promise<AISynthesis> {
  const userContent = buildPromptPayload(packet, news, mt5);

  let provider: 'OPENAI' | 'GEMINI' = 'GEMINI';
  let model = '';
  let parsed: RawAIStructured;

  if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 10) {
    try {
      provider = 'OPENAI';
      const out = await callOpenAIServerSide(userContent);
      model = out.model;
      parsed = out.data;
    } catch (err) {
      logServerError('ai_engine', `OpenAI fallback to Gemini: ${(err as Error).message}`);
      provider = 'GEMINI';
      const out = await callGeminiServerSide(userContent);
      model = out.model;
      parsed = out.data;
    }
  } else {
    const out = await callGeminiServerSide(userContent);
    model = out.model;
    parsed = out.data;
  }

  const now = Math.floor(Date.now() / 1000);
  const refPrice = packet.lastClosedCandle?.close ?? packet.formingCandle?.close ?? 0;

  const synthesis: AISynthesis = {
    id: `ai_${crypto.randomUUID().slice(0, 12)}`,
    symbol: packet.symbol,
    timeframe: packet.timeframe,
    createdAt: now,
    provider,
    model,
    decision: parsed.decision,
    confianceStructurelle: Math.max(0, Math.min(100, Math.round(parsed.confianceStructurelle))),
    confianceExplication: parsed.confianceExplication,
    tendance: parsed.tendance,
    unitePrincipale: packet.timeframe,
    convergence: parsed.convergence,
    entree: parsed.entree,
    stopLoss: parsed.stopLoss,
    tps: Array.isArray(parsed.tps) ? parsed.tps.slice(0, 7) : [],
    confirmation: parsed.confirmation,
    invalidation: parsed.invalidation,
    risque: parsed.risque,
    fondamental: parsed.fondamental,
    rapportDetaille: parsed.rapportDetaille,
    referencePrice: refPrice,
    dataQualityStatus: packet.quality.streamStatus,
  };

  db.prepare(
    `INSERT INTO analyses (id, symbol, timeframe, created_at, provider, model, decision, confiance_structurelle, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    synthesis.id,
    synthesis.symbol,
    synthesis.timeframe,
    synthesis.createdAt,
    synthesis.provider,
    synthesis.model,
    synthesis.decision,
    synthesis.confianceStructurelle,
    JSON.stringify(synthesis)
  );

  // Automatically register trackable forecast if directional
  registerForecastFromSynthesis(synthesis);

  return synthesis;
}
