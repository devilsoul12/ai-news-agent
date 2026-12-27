export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    const update = await request.json();
    const tgHost = "api." + "telegram.org";
    const geminiHost = "generativelanguage." + "googleapis.com";

    // 1. HANDLE INLINE BUTTON: "🔄 Try Another Post"
    if (update.callback_query && update.callback_query.data.startsWith("next_")) {
      const callbackId = update.callback_query.id;
      const chatId = update.callback_query.message?.chat?.id;

      await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/answerCallbackQuery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callback_query_id: callbackId,
          text: "Fetching next option... Arrives in ~60 seconds!"
        })
      });

      await triggerGitHubWithRetry(env, "next", chatId);
      return new Response("OK", { status: 200 });
    }

    // 2. HANDLE TEXT MESSAGES: /testcron, Human Replies & Weekly Analytics
    if (update.message && update.message.text) {
      const chatId = update.message.chat.id;
      const userText = update.message.text.trim();

      if (userText.startsWith("/start")) {
        return new Response("OK", { status: 200 });
      }

      if (userText.toLowerCase() === "/testcron") {
        await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: "Triggering daily post... Arrives in ~60 seconds."
          })
        });
        await triggerGitHubWithRetry(env, "daily", chatId);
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

  // 3. HARDENED DAILY TRIGGER (Runs at 6:30 PM IST / 13:00 UTC with 3x Retry)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(triggerGitHubWithRetry(env, "daily", env.TELEGRAM_CHAT_ID));
  }
};

// Shared 3x-Retry GitHub Dispatcher with Automatic Telegram Alert on Failure
async function triggerGitHubWithRetry(env, mode, alertChatId) {
  const ghHost = "api." + "github.com";
  const tgHost = "api." + "telegram.org";
  const owner = (env.GITHUB_OWNER || "devilsoul12").trim();
  const repo = (env.GITHUB_REPO || "ai-news-agent").trim();
  const url = `https://${ghHost}/repos/${owner}/${repo}/actions/workflows/daily_post.yml/dispatches`;

  let lastStatus = 0;
  let lastError = "";

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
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

      if (ghRes.ok) {
        return true; // Success (HTTP 204)
      }

      lastStatus = ghRes.status;
      lastError = await ghRes.text();
    } catch (err) {
      lastError = err.message;
    }

    // Wait 5 seconds before retrying if GitHub API blipped at :00
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }

  // Only messages you if all 3 attempts failed
  if (alertChatId) {
    await fetch(`https://${tgHost}/bot${env.TELEGRAM_BOT_TOKEN.trim()}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: String(alertChatId).trim(),
        text: `Daily Post Trigger Failed after 3 retries (${lastStatus}): ${lastError.slice(0, 200)}`
      })
    });
  }
  return false;
}
