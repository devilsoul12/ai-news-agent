export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    const update = await request.json();
    const tgHost = "api." + "telegram.org";
    const ghHost = "api." + "github.com";
    const geminiHost = "generativelanguage." + "googleapis.com";

    // Helper function to trigger GitHub Actions cleanly and report any error
    async function triggerGitHub(mode, chatId) {
      const owner = (env.GITHUB_OWNER || "devilsoul12").trim();
      const repo = (env.GITHUB_REPO || "ai-news-agent").trim();
      const url = `https://${ghHost}/repos/${owner}/${repo}/actions/workflows/daily_post.yml/dispatches`;

      const ghRes = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.GITHUB_TOKEN.trim()}`,
          "Accept": "application/vnd.github+json",
          "User-Agent": "Telegram-Bridge-Worker"
        },
        body: JSON.stringify({
          ref: "main",
          inputs: { mode: mode }
        })
      });

      if (!ghRes.ok && chatId) {
        const errBody = await ghRes.text();
        await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `GitHub Trigger Failed (${ghRes.status}): ${errBody.slice(0, 200)}`
          })
        });
      }
      return ghRes.ok;
    }

    // 1. HANDLE INLINE BUTTON: "🔄 Try Another Post"
    if (update.callback_query && update.callback_query.data.startsWith("next_")) {
      const callbackId = update.callback_query.id;
      const chatId = update.callback_query.message?.chat?.id;

      await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/answerCallbackQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callback_query_id: callbackId,
          text: "Sending Option #2/3... Arriving in ~15 seconds!"
        })
      });

      await triggerGitHub("next", chatId);
      return new Response("OK", { status: 200 });
    }

    // 2. HANDLE TEXT MESSAGES: /testcron, Human Replies & Weekly Analytics
    if (update.message && update.message.text) {
      const chatId = update.message.chat.id;
      const userText = update.message.text.trim();

      if (userText.startsWith("/start")) {
        return new Response("OK", { status: 200 });
      }

      // Instant manual test for the 6:30 PM daily alarm
      if (userText.toLowerCase() === "/testcron") {
        await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: "Testing 6:30 PM trigger... Post will arrive in ~20 seconds."
          })
        });
        await triggerGitHub("daily", chatId);
        return new Response("OK", { status: 200 });
      }

      let replyText = "";
      try {
        const isStats = userText.toLowerCase().startsWith("stats");
        const systemPrompt = isStats
          ? `You are an X (Twitter) growth strategist. Analyze these weekly post metrics:\n"${userText}"\n\nGive a crisp 3-bullet summary: 1) What worked best, 2) One bottleneck to fix, and 3) ONE specific A/B test to try next week. Never use em-dashes.`
          : `You run an AI account on X and are replying to a comment on your post:\n"${userText}"\n\nWrite a natural, polite reply that directly responds to the exact words and vibe of their comment.\nSTRICT RULES:\n- Read what they actually said and build on THEIR specific point rather than using a generic template question.\n- Keep the tone equal, curious, and conversational, like talking with a peer you respect.\n- Do not assume they are a beginner or offer basic tutorials.\n- NEVER use em-dashes (—), en-dashes (–), double hyphens (--), hashtags, or rocket/robot emojis. Use normal commas or periods only.\n- Keep it strictly under 240 characters. Output ONLY the reply text.`;

        const models = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
        let aiData = null;

        for (const model of models) {
          const geminiUrl = `https://${geminiHost}/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY.trim()}`;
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

        replyText =
          aiData?.candidates?.[0]?.content?.parts?.[0]?.text ||
          "Gemini is briefly busy, please send that message again in 10 seconds.";
        replyText = replyText.replace(/[—–]/g, ", ");
      } catch (err) {
        replyText = `Worker Error: ${err.message}`;
      }

      await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: replyText.trim()
        })
      });
    }

    return new Response("OK", { status: 200 });
  },

  // 3. EXACT-SECOND DAILY TRIGGER (Runs at 6:30 PM IST / 13:00 UTC)
  async scheduled(event, env, ctx) {
    const ghHost = "api." + "github.com";
    const owner = (env.GITHUB_OWNER || "devilsoul12").trim();
    const repo = (env.GITHUB_REPO || "ai-news-agent").trim();

    ctx.waitUntil(
      fetch(
        `https://${ghHost}/repos/${owner}/${repo}/actions/workflows/daily_post.yml/dispatches`,
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.GITHUB_TOKEN.trim()}`,
            "Accept": "application/vnd.github+json",
            "User-Agent": "Telegram-Bridge-Worker"
          },
          body: JSON.stringify({
            ref: "main",
            inputs: { mode: "daily" }
          })
        }
      )
    );
  }
};
