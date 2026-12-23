import json
import os
import time
from bs4 import BeautifulSoup
import feedparser
from google import genai
from google.genai import types
import requests

# 1. BROAD HIGH-CREDIBILITY RSS SOURCES
RSS_FEEDS = [
    # Official AI Labs & Tech Giants
    "https://openai." + "com/news/rss.xml",
    "https://blog." + "google/technology/ai/rss/",
    "https://huggingface." + "co/blog/feed.xml",
    "https://blogs.microsoft." + "com/ai/feed/",
    "https://blogs.nvidia." + "com/blog/category/deep-learning/feed/",
    # Top Tech & AI Journalism
    "https://techcrunch." + "com/category/artificial-intelligence/feed/",
    "https://theverge." + "com/rss/ai-artificial-intelligence/index.xml",
    "https://technologyreview." + "com/topic/artificial-intelligence/feed",
    "https://venturebeat." + "com/category/ai/feed/",
    "https://arstechnica." + "com/ai/feed/",
    # Popular Independent AI Bloggers & Developer Community
    "https://simonwillison." + "net/atom/everything/",
    "https://hnrss." + "org/newest?q=AI+OR+LLM&points=100",
]

# 2. PUBLIC TELEGRAM AI CHANNELS
TELEGRAM_CHANNELS = [
    "testingcatalog",
    "bestaitoolsai",
]

POSTED_FILE = "posted.txt"
OPTIONS_FILE = "options.json"


def load_posted_urls():
  if not os.path.exists(POSTED_FILE):
    return set()
  with open(POSTED_FILE, "r", encoding="utf-8") as f:
    return set(line.strip() for line in f if line.strip())


def save_posted_url(url):
  with open(POSTED_FILE, "a", encoding="utf-8") as f:
    f.write(url.strip() + "\n")


def fetch_latest_news(posted_urls):
  articles = []
  for url in RSS_FEEDS:
    try:
      feed = feedparser.parse(url)
      for entry in feed.entries[:3]:
        link = entry.get("link", "").strip()
        if link and link not in posted_urls:
          articles.append({
              "source": feed.feed.get("title", url),
              "title": entry.get("title", ""),
              "link": link,
              "summary": entry.get("summary", "")[:450],
          })
    except Exception as e:
      print(f"Skipped feed {url}: {e}")
  return articles


def fetch_telegram_channels(posted_urls):
  tg_articles = []
  headers = {"User-Agent": "Mozilla/5.0"}
  for channel in TELEGRAM_CHANNELS:
    try:
      url = "https://" + f"t.me/s/{channel}"
      res = requests.get(url, headers=headers, timeout=10)
      soup = BeautifulSoup(res.text, "html.parser")
      messages = soup.find_all("div", class_="tgme_widget_message_wrap")

      for msg in messages[-5:]:
        link_tag = msg.find("a", class_="tgme_widget_message_date")
        text_tag = msg.find("div", class_="tgme_widget_message_text")
        if not link_tag or not text_tag:
          continue

        post_url = link_tag.get("href", "").strip()
        post_text = text_tag.get_text(" ", strip=True)

        if "telega.io" in post_text.lower() or post_url in posted_urls:
          continue

        tg_articles.append({
            "source": f"Telegram @{channel}",
            "title": post_text[:100],
            "link": post_url,
            "summary": post_text[:450],
        })
    except Exception as e:
      print(f"Skipped Telegram channel {channel}: {e}")
  return tg_articles


def extract_og_image_bytes(article_url):
  try:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        )
    }
    res = requests.get(article_url, headers=headers, timeout=10)
    soup = BeautifulSoup(res.text, "html.parser")
    og_img = soup.find("meta", property="og:image")
    if og_img and og_img.get("content"):
      img_url = og_img["content"]
      img_res = requests.get(img_url, headers=headers, timeout=10)
      if img_res.status_code == 200 and len(img_res.content) > 1000:
        return img_res.content
  except Exception as e:
    print("Image fetch skipped:", e)
  return None


def generate_top_posts(articles):
  client = genai.Client(api_key=os.environ["GEMINI_API_KEY"].strip())

  prompt = f"""
    You are a sharp, human AI curator for X (Twitter). Review these recent stories gathered from official AI labs, tech journalists, independent AI bloggers, developer communities, and AI Telegram channels:
    {json.dumps(articles[:30])}

    TASK:
    1. Filter strictly for high-credibility, verifiable announcements, new tools, research breakthroughs, or real trends. Note: Telegram channels like @testingcatalog sometimes share early leaks or rumors; only select a Telegram channel story if it is confirmed or corroborated by official announcements or credible reporting, and drop unverified rumors or ads.
    2. Pick the TOP 3 distinct stories from different angles/sources.
    3. For EACH of the 3 stories, write:
       - `main_tweet`: Clear, engaging, and easy to understand without heavy jargon, written like a real human sharing a cool discovery. Must be STRICTLY under 270 characters. Do NOT include any links in `main_tweet`. NEVER use em-dashes (—), en-dashes (–), or double hyphens (--). Use normal commas or periods.
       - `source_reply`: A short, natural follow-up reply containing the exact source URL (keep total reply under 270 characters, accounting for X counting URLs as 23 chars).
       - `chosen_url`: The exact URL of that story.

    Output strictly valid JSON as a list of 3 objects under the key "options".
    """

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
      data = json.loads(response.text)["options"]
      for item in data:
        item["main_tweet"] = (
            item["main_tweet"]
            .replace("—", ", ")
            .replace("–", ", ")
            .replace("--", ", ")
        )
        item["source_reply"] = (
            item["source_reply"]
            .replace("—", ", ")
            .replace("–", ", ")
            .replace("--", ", ")
        )
      return data
    except Exception as e:
      print(f"Attempt {attempt + 1} ({model_name}) failed: {e}")
      if attempt < len(models_to_try) - 1:
        time.sleep(10)
      else:
        raise


def send_option_to_telegram(options, index=0):
  token = os.environ["TELEGRAM_BOT_TOKEN"].strip()
  chat_id = os.environ["TELEGRAM_CHAT_ID"].strip()
  tg_host = "api." + "telegram.org"
  base_url = f"https://{tg_host}/bot{token}"

  post_data = options[index]
  img_bytes = extract_og_image_bytes(post_data["chosen_url"])

  if img_bytes:
    requests.post(
        f"{base_url}/sendPhoto",
        data={
            "chat_id": chat_id,
            "caption": f"📸 Option {index + 1}/{len(options)} Media",
        },
        files={"photo": ("cover.jpg", img_bytes, "image/jpeg")},
    )

  requests.post(
      f"{base_url}/sendMessage",
      data={"chat_id": chat_id, "text": post_data["main_tweet"]},
  )

  next_index = (index + 1) % len(options)
  keyboard = {
      "inline_keyboard": [[{
          "text": f"🔄 Try Another Post (Show {next_index + 1}/{len(options)})",
          "callback_data": f"next_{next_index}",
      }]]
  }

  requests.post(
      f"{base_url}/sendMessage",
      data={
          "chat_id": chat_id,
          "text": post_data["source_reply"],
          "reply_markup": json.dumps(keyboard),
      },
  )

  save_posted_url(post_data["chosen_url"])


if __name__ == "__main__":
  mode = os.environ.get("RUN_MODE", "daily")

  if mode == "next":
    with open(OPTIONS_FILE, "r", encoding="utf-8") as f:
      saved = json.load(f)
    next_idx = saved.get("current_index", 0)
    send_option_to_telegram(saved["options"], next_idx)
    saved["current_index"] = (next_idx + 1) % len(saved["options"])
    with open(OPTIONS_FILE, "w", encoding="utf-8") as f:
      json.dump(saved, f, indent=2)
  else:
    posted = load_posted_urls()
    news = fetch_latest_news(posted) + fetch_telegram_channels(posted)
    if not news:
      raise ValueError("No new unposted articles found.")
    options = generate_top_posts(news)
    send_option_to_telegram(options, index=0)
    with open(OPTIONS_FILE, "w", encoding="utf-8") as f:
      json.dump({"options": options, "current_index": 1}, f, indent=2)
