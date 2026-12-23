import time  # Add this at the very top of agent.py with your other imports


def generate_post(articles):
  client = genai.Client(api_key=os.environ["GEMINI_API_KEY"].strip())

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

  # Tries primary model, then falls back to secondary model if busy (503)
  models_to_try = [
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite",
  ]

  for attempt, model_name in enumerate(models_to_try):
    try:
      response = client.models.generate_content(
          model=model_name,
          contents=prompt,
          config=types.GenerateContentConfig(
              response_mime_type="application/json",
              temperature=0.4,
          ),
      )
      return json.loads(response.text)
    except Exception as e:
      print(f"Attempt {attempt + 1} ({model_name}) failed: {e}")
      if attempt < len(models_to_try) - 1:
        time.sleep(10)  # Wait 10 seconds before retrying
      else:
        raise
import json
import os
from bs4 import BeautifulSoup
import feedparser
from google import genai
from google.genai import types
import requests

# 1. FULL RSS FEED URLS (Built cleanly so paths stay intact)
RSS_FEEDS = [
    "https://openai.com" + "/news/rss.xml",
    "https://blog.google" + "/technology/ai/rss/",
    "https://techcrunch.com" + "/category/artificial-intelligence/feed/",
    "https://theverge.com" + "/rss/ai-artificial-intelligence/index.xml",
]


def fetch_latest_news():
  articles = []
  for url in RSS_FEEDS:
    feed = feedparser.parse(url)
    for entry in feed.entries[:3]:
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
  client = genai.Client(api_key=os.environ["GEMINI_API_KEY"].strip())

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
      model = "gemini-3.5-flash-lite",
      contents=prompt,
      config=types.GenerateContentConfig(
          response_mime_type="application/json",
          temperature=0.4,
      ),
  )
  return json.loads(response.text)


def send_to_telegram(post_data, image_url):
  token = os.environ["TELEGRAM_BOT_TOKEN"].strip()
  chat_id = os.environ["TELEGRAM_CHAT_ID"].strip()

  # Proper Telegram Bot API endpoint
  tg_host = "api.telegram.org"
  base_url = f"https://{tg_host}/bot{token}"

  if image_url:
    img_res = requests.post(
        f"{base_url}/sendPhoto",
        data={
            "chat_id": chat_id,
            "photo": image_url,
            "caption": "📸 Official Media Preview",
        },
    )
    print("Photo response:", img_res.text)

  msg1 = requests.post(
      f"{base_url}/sendMessage",
      data={"chat_id": chat_id, "text": post_data["main_tweet"]},
  )
  print("Main tweet response:", msg1.text)

  msg2 = requests.post(
      f"{base_url}/sendMessage",
      data={"chat_id": chat_id, "text": post_data["source_reply"]},
  )
  print("Source reply response:", msg2.text)


if __name__ == "__main__":
  news = fetch_latest_news()
  print(f"Fetched {len(news)} articles.")
  if not news:
    raise ValueError("No articles fetched from RSS feeds.")
  draft = generate_post(news)
  img_url = extract_og_image(draft["chosen_url"])
  send_to_telegram(draft, img_url)
