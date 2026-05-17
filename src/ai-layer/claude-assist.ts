import Anthropic from '@anthropic-ai/sdk';

function extractManualComments(goCode: string): string[] {
  return goCode
    .split('\n')
    .filter((line) => line.includes('[polyglotshift] MANUAL'));
}

export async function assistedTranspile(
  sourceCode: string,
  language: 'javascript' | 'typescript' | 'java',
  context: { irSoFar: string; goImports: string[] }
): Promise<{ goCode: string; confidence: number; warnings: string[] }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    const fallback = `package main\n\n// [polyglotshift] ASSISTED: review needed\n`;
    return { goCode: fallback, confidence: 0.5, warnings: ['no api key'] };
  }

  const client = new Anthropic({ apiKey: key });
  const response = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    system: `You are a code transpiler. Convert ${language} to idiomatic Go. Output only Go code. Imports: ${context.goImports.join(', ')}`,
    messages: [{ role: 'user', content: sourceCode }]
  });

  const block = response.content.find((c) => c.type === 'text');
  const goCode = block && 'text' in block ? block.text : 'package main\n';
  const warnings = extractManualComments(goCode);
  return { goCode, confidence: warnings.length === 0 ? 0.9 : 0.6, warnings };
}
