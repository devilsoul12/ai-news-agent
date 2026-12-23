import os
import json
import time
import feedparser
import requests
from bs4 import BeautifulSoup
from google import genai
from google.genai import types

# 1. VERIFIED RSS SOURCES (Official Labs + Top Tech Outlets)
RSS_FEEDS = [
    "https://openai.com",
    "https://blog.google",
    "https://techcrunch.com",
    "https://theverge.com",
]


def fetch_latest_news():
    articles = []
    for url in RSS_FEEDS:
        feed = feedparser.parse(url)
        for entry in feed.entries[:3]:  # Top 3 latest from each feed
            articles.append({
                "title": entry.get("title", ""),
                "link": entry.get("link", ""),
                "summary": entry.get("summary", "")[:500],
            })
    return articles


def extract_og_image(article_url):
    try:
        headers = {"User-Agent": "Mozilla/5.0"}
        res = requests.get(article_url, headers=headers, timeout=10)
        soup = BeautifulSoup(res.text, "html.parser")
        og_img = soup.find("meta", property="og:image")
        if og_img and og_img.get("content"):
            return og_img["content"]
    except Exception:
        pass
    return None


def generate_post(articles):
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])

    prompt = f"""
    You are an expert AI news curator for X (Twitter). Review these recent stories from verified outlets:
    {json.dumps(articles)}

    TASK:
    1. Pick the single most impactful, verified AI news story, tool release, or trend from the list.
    2. Write `main_tweet`: A beginner-friendly, engaging post accessible to non-tech users. Must be STRICTLY under 270 characters. Do NOT include any links in `main_tweet`.
    3. Write `source_reply`: A short follow-up reply containing the exact source URL (remember X counts any URL as 23 characters; keep total reply under 270 characters).
    4. Output `chosen_url`: The exact URL of the story you chose.

    Output strictly valid JSON with keys: "main_tweet", "source_reply", "chosen_url".
    """

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.4,
        ),
    )
    return json.loads(response.text)


def send_to_telegram(post_data, image_url):
    token = os.environ["TELEGRAM_BOT_TOKEN"]
    chat_id = os.environ["TELEGRAM_CHAT_ID"]
    base_url = f"https://telegram.org{token}"

    # Send Official Image if available
    if image_url:
        requests.post(
            f"{base_url}/sendPhoto",
            data={
                "chat_id": chat_id,
                "photo": image_url,
                "caption": "📸 Official Media Preview",
            },
        )

    # Send Main Post (Clean for 1-tap copy)
    requests.post(
        f"{base_url}/sendMessage",
        data={"chat_id": chat_id, "text": post_data["main_tweet"]},
    )

    # Send Source Reply (Clean for 1-tap copy)
    requests.post(
        f"{base_url}/sendMessage",
        data={"chat_id": chat_id, "text": post_data["source_reply"]},
    )


if __name__ == "__main__":
    news = fetch_latest_news()
    draft = generate_post(news)
    img_url = extract_og_image(draft["chosen_url"])
    send_to_telegram(draft, img_url)
