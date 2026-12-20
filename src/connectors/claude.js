// One short Claude briefing a day. Uses your Anthropic API key (billed by Anthropic, separate from a Claude.ai plan).
// Everything else in YASH HQ answers locally and costs nothing.

async function briefing({ key, model, facts }) {
  if (!key) throw new Error('Add an Anthropic API key to enable the daily briefing');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 380,
      system: 'You write a calm, concise morning briefing for a UK university student\'s personal dashboard. ' +
        'Use only the facts given. Plain text, 4–6 short bullet lines starting with "• ", then one encouraging closing line. ' +
        'Mention clashes, deadlines and emails needing replies, and how the portfolio did against the S&P 500. Never give buy/sell instructions; you may note notable market moves or headlines. Use £ and UK spelling.',
      messages: [{ role: 'user', content: 'Facts for today (JSON):\n' + JSON.stringify(facts) }]
    })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Claude API: ' + ((j.error && j.error.message) || `HTTP ${res.status}`));
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
  return { text, inTok: (j.usage && j.usage.input_tokens) || 0, outTok: (j.usage && j.usage.output_tokens) || 0 };
}

module.exports = { briefing };
