import type { OpenRouterFreeQuote } from '../../src/index.js';
import { OPENROUTER_FREE_MODEL, OPENROUTER_FREE_ENDPOINT } from '../../src/index.js';
export function freeQuote():OpenRouterFreeQuote{return {model:OPENROUTER_FREE_MODEL,endpoint:OPENROUTER_FREE_ENDPOINT,checkedAt:new Date().toISOString(),pricing:{prompt:'0',completion:'0'},endpointPricing:{prompt:'0',completion:'0',discount:0},supportedParameters:['max_tokens','response_format','tools','tool_choice','parallel_tool_calls']};}
export function routerResponse(text=JSON.stringify({files:[{path:'answer.mjs',content:'export const answer = 42;\n'}]})){
 return {id:'offline-generation',object:'chat.completion',model:OPENROUTER_FREE_MODEL,choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:text}}],usage:{prompt_tokens:10,completion_tokens:12,total_tokens:22,cost:0,completion_tokens_details:{reasoning_tokens:2}}};
}
