export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    const update = await request.json();
        const tgHost = "api.telegram.org";
    const ghHost = "api.github.com";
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

    // 2. HANDLE TEXT MESSAGES: Comment Replies & Weekly Analytics
    if (update.message && update.message.text) {
      const chatId = update.message.chat.id;
      const userText = update.message.text.trim();

      if (userText.startsWith("/start")) {
        return new Response("OK", { status: 200 });
      }

      const isStats = userText.toLowerCase().startsWith("stats");
      const systemPrompt = isStats
        ? `You are an X (Twitter) growth strategist for a beginner-friendly AI news account. Analyze these weekly post metrics:\n"${userText}"\n\nGive a crisp 3-bullet summary: 1) What worked best, 2) One bottleneck to fix, and 3) ONE specific A/B test to try on next week's posts (e.g., hook style, question vs. statement, or posting format). Keep it concise and actionable.`
        : `You are an X (Twitter) community manager for a techie yet beginner-friendly AI news account. Draft a warm, helpful, non-jargony reply to this comment on our post:\n"${userText}"\n\nRules: Must be STRICTLY under 270 characters. Output ONLY the copy-ready reply text with no quotes or extra commentary.`;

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
            break; // Stop as soon as one model succeeds
          }
        }

        const replyText =
          aiData?.candidates?.[0]?.content?.parts?.[0]?.text ||
          "⚠️ Gemini is briefly busy—please send that message again in 10 seconds.";
        body: JSON.stringify({
          chat_id: chatId,
          text: replyText.trim()
        })
      });
    }

    return new Response("OK", { status: 200 });
  }
};
