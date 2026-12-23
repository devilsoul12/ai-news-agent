export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    const update = await request.json();
    const tgHost = "api.telegram.org";
    const ghHost = "https://github.com";
    const geminiHost = "generativelanguage." + "googleapis.com";

    // 1. HANDLE INLINE BUTTON: "🔄 Try Another Post"
    if (update.callback_query && update.callback_query.data.startsWith("next_")) {
      const callbackId = update.callback_query.id;

      await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callback_query_id: callbackId,
          text: "⏳ Sending Option #2/3... Arriving in ~15 seconds!"
        })
      });

      await fetch(
        `https://${ghHost}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/daily_post.yml/dispatches`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
            "Accept": "application/vnd.github+json",
            "User-Agent": "Telegram-Bridge-Worker"
          },
          body: JSON.stringify({
            ref: "main",
            inputs: { mode: "next" }
          })
        }
      );

      return new Response("OK", { status: 200 });
    }

    // 2. HANDLE TEXT MESSAGES: Human Replies & Weekly Analytics
    if (update.message && update.message.text) {
      const chatId = update.message.chat.id;
      const userText = update.message.text.trim();

      if (userText.startsWith("/start")) {
        return new Response("OK", { status: 200 });
      }

      const isStats = userText.toLowerCase().startsWith("stats");
      const systemPrompt = isStats
        ? `You are an X (Twitter) growth strategist. Analyze these weekly post metrics:\n"${userText}"\n\nGive a crisp 3-bullet summary: 1) What worked best, 2) One bottleneck to fix, and 3) ONE specific A/B test to try next week. Do not use em-dashes.`
        : `You run an AI account on X and are replying directly to someone who commented on your post:\n"${userText}"\n\nWrite a natural, polite, human reply that keeps a real conversation going.
STRICT RULES:
- NEVER assume they are a beginner or offer to teach/recommend beginner basics. Treat them as a sharp peer you can learn from.
- Ask a genuine, curious question back (e.g., what tools they are testing lately, what caught their eye, or if they've found any hidden gems).
- NEVER use em-dashes (—), en-dashes (–), double hyphens (--), hashtags, or rocket/robot emojis. Use standard commas or periods only.
- Sound like a real person typing on their phone, not a brand or customer support bot.
- Keep it strictly under 240 characters. Output ONLY the reply text.`;

      const models = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
      let aiData = null;

      for (const model of models) {
        const geminiUrl = `https://${geminiHost}/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
        const aiRes = await fetch(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: systemPrompt }] }]
          })
        });
        aiData = await aiRes.json();
        if (aiData?.candidates?.[0]?.content?.parts?.[0]?.text) {
          break;
        }
      }

      // Clean out any accidental em-dashes or en-dashes just in case
      let replyText =
        aiData?.candidates?.[0]?.content?.parts?.[0]?.text ||
        "Gemini is briefly busy, please send that message again in 10 seconds.";
      replyText = replyText.replace(/[—–]/g, ", ");

      await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: replyText.trim()
        })
      });
    }

    return new Response("OK", { status: 200 });
  }
};
