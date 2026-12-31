<div align="center">

![Making Waves. Social Trends, social campaign monitoring and review](docs/images/cover.en.webp)

[中文](README.md) · **English**

[**Open the site**](https://biyihan2005.github.io/social-trends/) · [Sample report](docs/demo-report.md) · [Set up a team site](docs/cloud.md) · [Prompt list](docs/prompts.md)

</div>

Social Trends is a website for checking how a social media campaign is doing. It covers rednote (小红书, Xiaohongshu), WeChat Official Accounts and X.

A product launch can put dozens of posts on several platforms at once. To see how it went, someone has to open each post and copy down the numbers. The costs sit in another spreadsheet, the comments have to be read separately, and at the end it all has to be turned into a report.

This site records the reads, likes and comments of every post at a fixed interval, draws them as curves and puts them next to the money spent. You can see which posts took off, whether paid promotion worked, which numbers look bought, and which comments still need a reply. When the campaign ends, you can export the report.

There is a demo campaign on the site. It is free and needs no account.

> The site itself is in Chinese only, and so are the linked guides. This page explains every screen in English, and there is a [short glossary](#words-you-will-see-on-screen) of the labels.

## Contents

- [Questions it answers](#questions-it-answers)
- [See the demo in three minutes](#see-the-demo-in-three-minutes)
- [What each page does](#what-each-page-does)
- [Use your own data](#use-your-own-data)
- [How alerts and numbers are worked out](#how-alerts-and-numbers-are-worked-out)
- [Why the pages look the way they do](#why-the-pages-look-the-way-they-do)
- [How it is built](#how-it-is-built)
- [Where your data is kept](#where-your-data-is-kept)
- [Common questions](#common-questions)
- [What it cannot do yet](#what-it-cannot-do-yet)
- [Run it on your computer](#run-it-on-your-computer)
- [Words you will see on screen](#words-you-will-see-on-screen)

## Questions it answers

| What you want to know | Where to look |
| --- | --- |
| How much was spent in total, and on each platform | The overview at the top of the home page |
| Which posts have a problem to deal with first | Alerts, on the home page |
| When a post started to grow | Post trends. Open a post to see the gain every 20 minutes |
| Whether paid promotion was worth it | The pale yellow band on a post's chart, or Review → Promotion |
| Whether sign-ups rose after the posts went out | Conversions |
| How many followers the official accounts gained | Followers |
| What people are asking, and what still needs a reply | Review → Comments |
| Whether to work with a creator again | The post ranking and the cost per thousand reads in Review |

It is meant for people in marketing, social media operations, PR and paid growth. If you work alone, open the site and import a spreadsheet. If several people need it, you can set up your own [team site](docs/cloud.md).

![Bring data in, read alerts, trends, costs and comments on the site, then export a report and tables](docs/images/flow.en.svg)

## See the demo in three minutes

The demo is the launch of an AI meeting notes app, with 27 posts. The posts, comments and costs are all simulated, so click anything you like. 「重置示例」 at the bottom of the page puts everything back.

![Home page of the demo, with the overview above and alerts below](docs/images/overview.webp)

A good order for a first visit:

1. Open the [site](https://biyihan2005.github.io/social-trends/) and scroll to the alerts. One WeChat article gained 9,168 reads in 20 minutes, but only 65 likes, saves and shares. Those reads were probably bought.
2. Click 「查看帖子」 to open the post. The red band on the chart marks the moment the reads jumped.
3. Go back and open the two posts about paid promotion. One clearly grew while it was promoted. The other cost ¥800 and hardly changed.
4. Open the campaign and go to 「转化数据」. The numbered circles are things that happened at that time. Click one to see which post it was and how sign-ups changed before and after.
5. Go to 「传播复盘 → 复盘报告」, preview the report and download it.

The guide in the top right corner of the site has the same steps, with buttons that take you straight to each post.

## What each page does

### Home

The dark panel is the overview. It opens on all platforms together. The large number is the total cost, and if you entered a budget, the line below says how much is left or how far over you are. Each platform has a card with its number of posts, its reads or impressions, what it cost, and the cost per thousand.

Click a card to switch to that platform and see one curve per post. Every curve starts at the moment the post went out, so older and newer posts can be compared. Click the dot at the end of a curve to open the post.

Below are the alerts, with problems on the left and good news on the right. Each one gives the time, the numbers and the reason. Once you have dealt with one, mark it as done and it folds away.

![Alerts, with problems on the left and good news on the right](docs/images/alerts.webp)

### Post trends

Each post has a card with three curves: reads, shares and likes. You can filter by platform and switch between running totals and the gain every 20 minutes. Totals show how far a post got. Gains show when it happened.

![Post trends page, one card per post](docs/images/trends.webp)

### A single post

This page shows the creator fee, the promotion cost, the cost per thousand reads and every kind of interaction. You can zoom in on part of the chart or show one metric at a time. Red marks a period that looks bought.

![A WeChat article with a suspicious jump in reads marked in red](docs/images/spike.webp)

For a promoted post, switch to gains. The pale yellow band is the time it was being promoted, so you can compare it with before and after.

![A promoted rednote post, with the promotion period in pale yellow](docs/images/promo.webp)

Further down are the tone of the comments and the ones that need a person to reply. For posts on X, you can also record reposts, quotes and replies from large accounts.

### Conversions (optional)

If you are launching a model or an API, you can import the hourly number of API applications and see whether it rose after the posts. For other products, use sign-ups or downloads. If you don't need this page, leave it out.

![API applications and post times on one chart, with clickable numbered events](docs/images/conversion.webp)

### Followers

Shows how many followers your official accounts gained during the campaign. Followers also come from other places, so treat this as a reference. It is not all due to the campaign.

### Review

There are five parts: platforms, posts, comments, promotion and the report. Write your conclusion, then download the full report as Markdown. The recorded readings and the comments can be exported as CSV and opened in Excel.

![Platform analysis in Review](docs/images/recap.webp)

### Manage

Add posts, change costs, record promotion periods, and pause or end the campaign.

### On a phone

Every page works on a phone.

![Home, alerts, post trends and review on a phone](docs/images/mobile.webp)

## Use your own data

There are three ways. Pick the one that fits.

| Way | Who it suits | What you need | Where data is kept |
| --- | --- | --- | --- |
| [Import a spreadsheet](docs/import.md) | You already have a campaign spreadsheet | Nothing, and it is free | Your browser |
| [Collect on your own computer](collector/README.md) | One person, with a computer that can stay on | An API key from a data service | Your computer, or a cloud database if you prefer |
| [Set up a team site](docs/cloud.md) | Several people, and it should keep running when computers are off | An API key, and accounts at GitHub, Supabase and Cloudflare | Your team's own Supabase |

### Import a spreadsheet

1. Click 「创建我的 Campaign」 and choose the Excel option as the data source.
2. Download the template (its headings are in Chinese), fill it in, save it from Excel as "CSV UTF-8", and import it.
3. Use one row for each time you checked a post. You need at least two readings to see growth. If you don't have a number, leave the cell empty. Don't enter 0.

### Automatic collection

The platforms do not hand out this data directly, so it comes from paid data services. Sign up on their website, buy a plan and get an API key. They may charge for every query.

| Platform | Service | Good to know |
| --- | --- | --- |
| rednote | [TikHub](https://www.tikhub.io/) | Read counts need extra access to Pugongying, rednote's creator marketplace |
| WeChat Official Accounts | [TikHub](https://www.tikhub.io/) | Some articles have no share count, so no share rate can be shown |
| X | [TwittrAPI](https://www.twittrapi.com/) or [XPOZ](https://www.xpoz.ai/), choose one | TwittrAPI gives views. XPOZ gives impressions and needs Live access |

Start with one post and set the number of queries to 1. Compare the result with the post itself and with the bill from the data service. If both are right, add more posts and queries.

To stop, pause the campaign. If you only close the page, a team site keeps collecting, and the service keeps charging.

If you are not sure how to set this up, copy a prompt from the [prompt list](docs/prompts.md) and let an AI assistant walk you through it. Never give it a password or an API key.

### Working as a team

A team site has its own address and requires sign-in. An admin sends an invitation link, and colleagues register through it. There are three roles:

| Role | What they can do |
| --- | --- |
| Viewer | See shared campaigns and download reports |
| Editor | Also create campaigns, add posts, start and pause collection |
| Admin | Also invite and disable members, enter API keys, set a monthly query limit and see the usage log |

A campaign you create is visible only to you until you share it with the team. Sharing it also shares its costs.

### Sorting comments with AI (optional)

The site sorts comments by keyword on its own, without AI. If there are a lot of them, an AI model can go through them again and write a draft with user quotes. A team site works with Kimi, DeepSeek, Zhipu GLM, Qwen, Doubao, MiniMax, Claude, Gemini and OpenAI, and you choose which. The desktop helper only supports OpenAI for now.

Before anything is sent, you see every comment that would go out and have to confirm. At most 60 are sent at a time. The AI company you chose bills you for it.

## How alerts and numbers are worked out

Alerts follow fixed rules and do not use AI. The rules are in [dist/signals.mjs](dist/signals.mjs), and you can change them.

| Alert | When it appears |
| --- | --- |
| Suspected fake reads | One interval gains at least 8 times the usual reads and at least 1,000, while likes, saves and shares are under 30% of their usual ratio |
| Natural breakout | The same kind of jump, at least 3,000 reads, and interactions grew with it |
| Sudden rise | Reads jumped, but interactions are missing or somewhat low, so the cause is unclear |
| Promotion problem | Gains during promotion are under 1.2 times the gains before it, or the interaction ratio fell below half |
| Promotion working | Gains during promotion are at least 1.5 times the gains before it, and interactions held up |
| Large account praised, criticised or mentioned you | The recorded account has at least 100,000 followers |

"Usual" is the median of the intervals just before, leaving out promoted ones. An alert means someone should take a look. It does not prove that numbers were faked, so talk to the creator before acting on it.

The numbers on the page follow these rules:

- **Missing stays blank.** If a platform gives no share count, there is no share rate. It is never filled in with 0.
- **Different counts are not added together.** Reads on rednote and WeChat, and impressions or views on X, mean different things, so they are listed by platform. Costs and interactions can be added, and the overview shows their totals.
- **A gain needs two readings.** If a reading was missed, a number went down or the data source changed, that interval is left blank.
- **Cost per thousand only uses posts with both a cost and a read count.** It is their total cost divided by their total reads, times 1,000. The page says how many posts were used.
- **ROI is hidden by default.** You have to enter the gross profit and every cost, then confirm. Growth during a promotion is not always caused by it.

## Why the pages look the way they do

**Problems come before charts.** Out of dozens of posts, only a few need attention on a given day. Alerts sit right under the overview so nobody has to hunt for them.

**Every alert shows its reasons.** "Abnormal data" on its own is no help. Each alert gives the time, the gain and the usual level, which is enough to go and ask the creator.

**The total comes first, then each platform.** A manager asks what it all cost. The person running it wants to know which platform was good value. So the total cost is the big number, the platforms sit beside it, and the curves are one click further in.

**Reads, shares and likes share one chart.** Bought traffic usually lifts reads alone, and that only shows when the lines are together. A post may have tens of thousands of reads and a few dozen shares, and on an ordinary scale the shares would vanish. On the totals chart, each step up the axis therefore stands for a larger amount, and a note under the chart says so.

**Colours keep their meaning.** Blue is always reads and impressions, teal is shares and orange is likes. The three were checked so that people with colour vision deficiency can tell them apart.

![Colours used on the site and what each is for](docs/images/palette.en.svg)

**Things move only when you change pages.** Nothing flashes when data refreshes. If your system is set to reduce motion, all animation is off.

**Gaps are stated openly.** Missing data, the limits of a rule and incomplete comments are all noted on the page, so nobody draws a conclusion from half the numbers.

## How it is built

![Where data goes in each of the three setups](docs/images/architecture.en.svg)

**The website** is plain JavaScript with no framework and nothing to install. Any static host can serve it. The charts are hand-written SVG. The public site runs on GitHub Pages.

**The team site** adds a backend on Cloudflare Workers. Every minute it looks for posts that are due, queries them and writes the results to Supabase. Each query is reserved before it is sent, which avoids checking the same post twice and paying twice.

**The desktop helper** is written in Python and has a small window. It takes the list of posts from the website, queries them on schedule, keeps the results in a local SQLite file by default, and hands them back to the website.

| Folder | What is in it |
| --- | --- |
| [`dist/`](dist) | The website. `core.mjs` handles data and calculations, `signals.mjs` the alert rules, `monitor.mjs` the pages, `plot.mjs` the curves, `app.css` the styles |
| [`cloud/`](cloud) | The team site backend. `worker.mjs` is the entry point, `team.mjs` handles members and invitations, `jobs.mjs` scheduled queries, `providers.mjs` the data services, `setup.sql` creates the database |
| [`collector/`](collector), `launch.pyw` | The desktop helper |
| [`docs/`](docs) | Guides, and the pictures used on this page |
| [`scripts/`](scripts) | Rebuilds the sample report, the prompt list and the drawings on this page |
| [`tests/`](tests) | Tests. They need no network and no API key |

Data structures, the collection process and field definitions are in the [architecture document](docs/architecture.md) (in Chinese).

## Where your data is kept

- **The public site** has no sign-in and does not accept API keys. An imported spreadsheet stays in the open page and is not uploaded. The page is also blocked from sending data to other sites.
- **To continue later**, click the lock in the top right corner before you close the page and set a passphrase. The data is encrypted and kept in that browser. A forgotten passphrase cannot be recovered, so export anything important.
- **A team site** keeps its data in your own Supabase project, where the author of this project cannot see it. API keys are encrypted before they are saved and are never shown again. Nobody can register without an invitation link.
- **Anyone who can sign in to your Supabase dashboard** can read the campaigns, costs and comments in the database. Look after that account.
- **Downloaded reports and tables are not encrypted.** They may contain costs and user comments, so check them before you send them on.

There is more detail in [SECURITY.md](SECURITY.md) (in Chinese).

## Common questions

**Does it cost anything?** The site is free, and so are the demo and importing spreadsheets. Automatic collection means paying a data service. Supabase and Cloudflare, which a team site uses, both have free tiers and charge their own prices beyond that.

**Can I just ask ChatGPT to look up the numbers?** Not reliably. Many posts can only be seen after signing in, an AI assistant will not check back every 20 minutes, and it sometimes makes a number up.

**Does it work for other platforms?** You can import spreadsheets for some others, such as Weibo. Automatic collection only covers rednote, WeChat and X.

**How often should it check?** The demo uses every 20 minutes. Checking more often catches short jumps, and costs more.

**Why are some places blank?** Either the platform did not give that number, or two readings could not be compared. Blank means unknown. It does not mean 0.

**Is a team site hard to set up?** You don't need to write code, but you will be going back and forth between three websites. The [setup guide](docs/cloud.md) says what to click at each step, and the prompts let an AI assistant guide you.

## What it cannot do yet

- Sign-in, invitations, collection and AI have only been tested with simulated data. They have not been run end to end on a real Supabase project, a real Cloudflare account or the paid APIs. Try it with one post first.
- It only follows posts you register. It does not search for new ones by keyword.
- It reads only the first page of comments, which does not stand for all of them.
- Activity from large accounts has to be entered by hand, because the data services do not return the follower counts of people who repost. In automatically collected campaigns you cannot enter it yet, and you cannot mark alerts as done.
- Conversion numbers have to be exported from your own system as CSV. There is no direct connection, and automatically collected campaigns do not support this page yet.
- With many posts waiting, or when a data service limits requests, updates can arrive later than planned.

## Run it on your computer

Download the code, run this in the project folder, and open <http://127.0.0.1:8763/>.

```sh
python3 -m http.server 8763 --bind 127.0.0.1 --directory dist
```

After changing code, run the tests. They need Node.js 22 and Python 3.10 or later.

```sh
node --test tests/*.test.mjs
python3 -B -m unittest discover -s tests -p 'test_*.py'
```

After changing the demo data, the prompts or the drawings, run this to update the documents. The covers are WebP exports, so export them again if you change `cover.svg` or `cover.en.svg`.

```sh
node scripts/example.mjs
```

Do not commit collection plans, exported tables or API keys to the repository.

## Words you will see on screen

| On screen | Meaning |
| --- | --- |
| 宣发总览 | Campaign overview |
| 监测提醒，要处理，好消息 | Alerts, to deal with, good news |
| 帖子趋势 | Post trends |
| 官号涨粉 | Official account followers |
| 转化数据 | Conversions |
| 传播复盘，复盘报告 | Review, campaign report |
| 管理本期 | Manage this campaign |
| 累计，每 20 分钟新增 | Running total, gain every 20 minutes |
| 小红书，公众号 | rednote, WeChat Official Accounts |
| 阅读，曝光，浏览 | Reads, impressions, views |
| 合作费，投流费 | Creator fee, promotion cost |
| 疑似刷量，自然爆发 | Suspected fake reads, natural breakout |
| 新手指南 | Beginner's guide |

## License

The code is released under the [MIT license](LICENSE). When you use third-party data services and social media content, follow their own terms.

Made by [BiYihan2005](https://github.com/BiYihan2005).

![](docs/images/wave.svg)
