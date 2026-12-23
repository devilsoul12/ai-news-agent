export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    const update = await request.json();

    if (update.callback_query && update.callback_query.data.startsWith("next_")) {
      const callbackId = update.callback_query.id;
      const tgHost = "api.telegram.org";
      const ghHost = "https://github.com";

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
    }

    return new Response("OK", { status: 200 });
  }
};
