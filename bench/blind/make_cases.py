#!/usr/bin/env python3
"""Writes cases.json for the blind benchmark: public pages in fixed categories, one question each.
Written by hand on 2026-12-21 WITHOUT running any of the compared tools on these pages; questions come from the
page's URL and general knowledge of what the page is for. No reference answers: answers are judged pairwise.
Only liveness was checked, with a plain curl status request: 404/410 URLs were replaced; blocked or slow sites (403, 429, timeouts)
stay in on purpose. Do not tune a tool against this set; after a tuning round, write a new set."""
import json, os

C = []
def add(cat, url, q):
    C.append({"id": f"b-{len(C)+1:03d}", "category": cat, "url": url, "question": q})

# --- encyclopedic (30)
for t, q in [
    ("Mount_Kilimanjaro", "How high is Mount Kilimanjaro and in which country is it?"),
    ("Danube", "How long is the Danube and into which sea does it flow?"),
    ("Marie_Curie", "Which Nobel Prizes did Marie Curie win and in which years?"),
    ("Great_Barrier_Reef", "How large is the Great Barrier Reef and what threatens it?"),
    ("Penicillin", "Who discovered penicillin and when?"),
    ("Transistor", "Who invented the transistor and in which year?"),
    ("Saturn", "How many confirmed moons does Saturn have and which is the largest?"),
    ("Byzantine_Empire", "When did the Byzantine Empire end and what event marked its end?"),
    ("Photosynthesis", "What are the inputs and outputs of photosynthesis?"),
    ("Linux_kernel", "Who started the Linux kernel and in which year was it first released?"),
    ("Euro", "When was the euro introduced as cash and how many countries use it?"),
    ("Antarctica", "What is the lowest temperature recorded in Antarctica?"),
    ("Hubble_Space_Telescope", "When was the Hubble Space Telescope launched and how many servicing missions were there?"),
    ("Amazon_River", "How long is the Amazon River and what is its average discharge?"),
    ("Enigma_machine", "Who led the codebreaking of Enigma at Bletchley Park?"),
    ("Hadron_collider", "What is the circumference of the Large Hadron Collider?"),
    ("Coffee", "Which countries are the largest coffee producers?"),
    ("Tokyo", "What is the population of the Tokyo metropolis?"),
    ("Insulin", "When was insulin first used to treat a patient and by whom?"),
    ("Rosetta_Stone", "Where is the Rosetta Stone kept and in which scripts is it written?"),
]:
    add("encyclopedia", "https://en.wikipedia.org/wiki/" + t, q)
for t, q in [
    ("Zugspitze", "Wie hoch ist die Zugspitze und wann wurde sie erstmals bestiegen?"),
    ("Kölner_Dom", "Wann wurde der Kölner Dom fertiggestellt und wie hoch sind die Türme?"),
    ("Bodensee", "Welche Fläche hat der Bodensee und welche Länder grenzen an ihn?"),
    ("Grundgesetz_für_die_Bundesrepublik_Deutschland", "Wann trat das Grundgesetz in Kraft?"),
    ("Deutsche_Bahn", "Wie viele Mitarbeiter hat die Deutsche Bahn?"),
]:
    add("encyclopedia-de", "https://de.wikipedia.org/wiki/" + t, q)
add("encyclopedia", "https://www.britannica.com/place/Mount-Everest", "How high is Mount Everest according to the article?")
add("encyclopedia", "https://www.britannica.com/biography/Ada-Lovelace", "Why is Ada Lovelace considered a pioneer of computing?")
add("encyclopedia", "https://plato.stanford.edu/entries/turing-machine/", "What is a Turing machine according to the entry?")
add("encyclopedia", "https://www.ncbi.nlm.nih.gov/books/NBK279396/", "What is the topic of this NCBI book chapter and its key points?")
add("encyclopedia", "https://simple.wikipedia.org/wiki/Moon", "How far is the Moon from Earth?")

# --- technical documentation (35)
for u, q in [
    ("https://docs.python.org/3/library/asyncio-task.html", "How do you run several coroutines concurrently and wait for all of them?"),
    ("https://docs.python.org/3/whatsnew/3.13.html", "What are the main new features of Python 3.13?"),
    ("https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout", "How do you define a grid with three equal columns?"),
    ("https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy", "What does the Content-Security-Policy header do and name two directives."),
    ("https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch", "How do you send a JSON POST request with fetch?"),
    ("https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html", "What are the three ownership rules in Rust?"),
    ("https://go.dev/doc/effective_go", "How does Go recommend naming getters?"),
    ("https://kubernetes.io/docs/concepts/workloads/pods/", "What is a Pod in Kubernetes?"),
    ("https://kubernetes.io/docs/concepts/services-networking/service/", "What Service types does Kubernetes offer?"),
    ("https://docs.docker.com/build/building/multi-stage/", "Why use multi-stage builds and how do you copy from an earlier stage?"),
    ("https://www.postgresql.org/docs/current/indexes-types.html", "Which index types does PostgreSQL support?"),
    ("https://www.postgresql.org/docs/current/sql-createtable.html", "How do you declare a column that is generated always as identity?"),
    ("https://sqlite.org/wal.html", "What are the advantages of WAL mode in SQLite?"),
    ("https://nginx.org/en/docs/http/ngx_http_proxy_module.html", "What does proxy_pass do and what is its default for proxy_http_version?"),
    ("https://git-scm.com/docs/git-rebase", "What does git rebase --onto do?"),
    ("https://react.dev/reference/react/useEffect", "When does useEffect run and how do you clean up?"),
    ("https://vuejs.org/guide/essentials/reactivity-fundamentals.html", "What is the difference between ref and reactive in Vue?"),
    ("https://nodejs.org/api/fs.html", "How do you read a file asynchronously with promises in Node.js?"),
    ("https://www.typescriptlang.org/docs/handbook/2/generics.html", "How do you constrain a generic type parameter?"),
    ("https://fastapi.tiangolo.com/tutorial/body/", "How do you declare a request body with Pydantic in FastAPI?"),
    ("https://docs.djangoproject.com/en/stable/topics/db/queries/", "How do you filter a queryset with OR conditions in Django?"),
    ("https://pandas.pydata.org/docs/user_guide/merging.html", "What is the difference between merge and concat in pandas?"),
    ("https://numpy.org/doc/stable/user/basics.broadcasting.html", "What are the broadcasting rules in NumPy?"),
    ("https://pytorch.org/docs/stable/notes/cuda.html", "How do you check whether CUDA is available in PyTorch?"),
    ("https://redis.io/docs/latest/develop/data-types/streams/", "What is a Redis stream and which command adds an entry?"),
    ("https://www.terraform.io/language/state", "Why does Terraform keep state?"),
    ("https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions", "How do you run a job only on pushes to main?"),
    ("https://code.visualstudio.com/docs/editor/debugging", "How do you create a launch configuration in VS Code?"),
    ("https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/keywords/async", "What does the async keyword do in C#?"),
    ("https://cloud.google.com/storage/docs/storage-classes", "Which storage classes does Cloud Storage offer?"),
    ("https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html", "What happens when you delete an object in a versioned S3 bucket?"),
    ("https://www.rfc-editor.org/rfc/rfc8446", "Which handshake modes does TLS 1.3 support?"),
    ("https://www.rfc-editor.org/rfc/rfc9114", "What does RFC 9114 specify?"),
    ("https://datatracker.ietf.org/doc/html/rfc6749", "Which grant types does OAuth 2.0 define?"),
    ("https://semver.org/", "When should you increase the major version?"),
]:
    add("docs", u, q)

# --- shops, marketplaces, classifieds (35): listings change; questions ask what is on the page
for u, q in [
    ("https://www.ebay.com/b/Laptops-Netbooks/175672/bn_1648276", "What kinds of laptops are listed and what price range is shown?"),
    ("https://www.ebay.de/b/Fahrrader/177831/bn_1938018", "Welche Fahrräder werden angeboten und zu welchen Preisen?"),
    ("https://www.etsy.com/c/jewelry/necklaces", "What types of necklaces are shown and at what prices?"),
    ("https://www.amazon.com/dp/B0BSHF7WHW", "What product is this and what does it cost?"),
    ("https://www.amazon.de/dp/B0CHX2F5QT", "Welches Produkt ist das und was kostet es?"),
    ("https://www.mobile.de/", "What can you search for on this site and which filters are offered?"),
    ("https://www.autoscout24.de/lst/volkswagen/golf", "Welche VW Golf werden angeboten und zu welchen Preisen?"),
    ("https://www.ikea.com/us/en/p/billy-bookcase-white-00263850/", "What are the dimensions and the price of the BILLY bookcase?"),
    ("https://www.ikea.com/de/de/p/kallax-regal-weiss-80275887/", "Welche Maße und welchen Preis hat das KALLAX-Regal?"),
    ("https://www.bestbuy.com/site/searchpage.jsp?st=oled+tv", "Which OLED TVs are listed and at what prices?"),
    ("https://www.walmart.com/browse/electronics/3944", "Which product categories are shown in electronics?"),
    ("https://www.zalando.de/herrenschuhe/", "Welche Schuharten und Marken werden gezeigt?"),
    ("https://www.otto.de/technik/smartphone/", "Welche Smartphones werden angeboten und zu welchen Preisen?"),
    ("https://www.mediamarkt.de/de/category/notebooks-2.html", "Welche Notebooks werden angeboten und zu welchen Preisen?"),
    ("https://www.idealo.de/preisvergleich/ProductCategory/3751.html", "Welche Produkte werden verglichen und welche Preisspanne gibt es?"),
    ("https://geizhals.de/?cat=hvent", "Welche Produkte werden gezeigt und welche Preise haben sie?"),
    ("https://www.kleinanzeigen.de/s-fahrraeder/c217", "Welche Fahrräder werden inseriert und zu welchen Preisen?"),
    ("https://www.immobilienscout24.de/", "Was kann man auf dieser Seite suchen?"),
    ("https://www.booking.com/city/de/berlin.html", "What does the page say about hotels in Berlin and their prices?"),
    ("https://www.airbnb.com/berlin-germany/stays", "What kinds of stays in Berlin are shown and at what prices?"),
    ("https://www.aliexpress.com/category/702/laptops.html", "Which laptops are listed and at what prices?"),
    ("https://www.newegg.com/p/pl?d=rtx+4070", "Which RTX 4070 cards are listed and at what prices?"),
    ("https://www.bol.com/nl/nl/l/laptops/4770/", "Welke laptops worden aangeboden en voor welke prijzen?"),
    ("https://www.decathlon.de/browse/c0-alle-sportarten-a-z/c1-fahrrad-welt/_/N-1o9zrkv", "Welche Fahrräder werden angeboten?"),
    ("https://www.lidl.de/c/angebote/a10006065", "Welche Angebote werden gezeigt?"),
    ("https://www.apple.com/shop/buy-iphone/iphone-16", "Which iPhone 16 models are offered and what do they cost?"),
    ("https://store.google.com/us/product/pixel_9", "What does the Pixel 9 cost and what are its key specs?"),
    ("https://www.samsung.com/us/smartphones/galaxy-s24/buy/", "What does the Galaxy S24 cost?"),
    ("https://www.raspberrypi.com/products/raspberry-pi-400/", "What is the Raspberry Pi 400 and which processor does it use?"),
    ("https://www.thomann.de/de/e-gitarren.html", "Welche E-Gitarren werden angeboten und zu welchen Preisen?"),
    ("https://www.chewy.com/b/dry-food-294", "Which dry dog foods are listed?"),
    ("https://www.target.com/c/tvs-home-theater-electronics/-/N-5xtdj", "Which TVs are listed and at what prices?"),
    ("https://www.costco.com/laptops.html", "Which laptops are listed and at what prices?"),
    ("https://www.homedepot.com/b/Tools-Power-Tools-Drills/N-5yc1vZc27f", "Which drills are listed and at what prices?"),
    ("https://www.wayfair.com/furniture/sb0/sofas-c413892.html", "Which sofas are listed and at what prices?"),
]:
    add("shop", u, q)

# --- news and magazines (25): front pages and section pages, questions about what is reported
for u, q in [
    ("https://www.bbc.com/news/technology", "What are the main technology stories on this page?"),
    ("https://www.reuters.com/technology/", "What are the main technology stories on this page?"),
    ("https://apnews.com/hub/science", "What are the main science stories on this page?"),
    ("https://www.theguardian.com/science", "What are the main science stories on this page?"),
    ("https://arstechnica.com/", "What are the main stories on the front page?"),
    ("https://www.theverge.com/tech", "What are the main tech stories on this page?"),
    ("https://www.wired.com/category/science/", "What are the main science stories on this page?"),
    ("https://www.heise.de/", "Was sind die wichtigsten Meldungen auf der Startseite?"),
    ("https://www.golem.de/", "Was sind die wichtigsten Meldungen auf der Startseite?"),
    ("https://www.spiegel.de/wissenschaft/", "Was sind die wichtigsten Wissenschaftsmeldungen?"),
    ("https://www.tagesschau.de/wirtschaft", "Was sind die wichtigsten Wirtschaftsmeldungen?"),
    ("https://www.zeit.de/digital/index", "Was sind die wichtigsten Digital-Meldungen?"),
    ("https://www.nytimes.com/section/technology", "What are the main technology stories on this page?"),
    ("https://www.washingtonpost.com/technology/", "What are the main technology stories on this page?"),
    ("https://www.economist.com/science-and-technology", "What are the main science and technology articles?"),
    ("https://www.ft.com/technology", "What are the main technology stories on this page?"),
    ("https://www.lemonde.fr/pixels/", "Quels sont les principaux articles de cette rubrique ?"),
    ("https://elpais.com/tecnologia/", "¿Cuáles son las principales noticias de tecnología?"),
    ("https://news.ycombinator.com/", "What are the top stories and how many points do they have?"),
    ("https://www.nature.com/news", "What are the main news items on this page?"),
    ("https://www.science.org/news", "What are the main news items on this page?"),
    ("https://techcrunch.com/", "What are the main stories on the front page?"),
    ("https://www.bloomberg.com/technology", "What are the main technology stories on this page?"),
    ("https://www.npr.org/sections/science/", "What are the main science stories on this page?"),
    ("https://www.aljazeera.com/economy/", "What are the main economy stories on this page?"),
]:
    add("news", u, q)

# --- government and institutions (25)
for u, q in [
    ("https://www.gov.uk/vat-rates", "What are the current VAT rates in the UK?"),
    ("https://www.gov.uk/national-minimum-wage-rates", "What are the current national minimum wage rates in the UK?"),
    ("https://www.irs.gov/filing/federal-income-tax-rates-and-brackets", "What are the US federal income tax brackets for a single filer?"),
    ("https://www.usa.gov/passport", "How do you apply for a US passport?"),
    ("https://www.bundesregierung.de/breg-de/aktuelles", "Was sind die aktuellen Meldungen der Bundesregierung?"),
    ("https://www.bundesfinanzministerium.de/Web/DE/Home/home.html", "Welche Themen stehen auf der Startseite?"),
    ("https://www.destatis.de/DE/Themen/Gesellschaft-Umwelt/Bevoelkerung/Bevoelkerungsstand/_inhalt.html", "Wie viele Einwohner hat Deutschland laut Destatis?"),
    ("https://www.arbeitsagentur.de/arbeitslos-arbeit-finden/arbeitslosengeld", "Wie lange und wie viel Arbeitslosengeld bekommt man?"),
    ("https://www.bsi.bund.de/DE/Home/home_node.html", "Welche Warnungen und Themen zeigt das BSI auf der Startseite?"),
    ("https://european-union.europa.eu/principles-countries-history/country-profiles_en", "How many EU member countries are there and which are listed?"),
    ("https://commission.europa.eu/priorities-2024-2029_en", "What are the Commission's priorities for 2024 to 2029?"),
    ("https://www.ecb.europa.eu/stats/policy_and_exchange_rates/key_ecb_interest_rates/html/index.en.html", "What are the current key ECB interest rates?"),
    ("https://www.who.int/news-room/fact-sheets/detail/malaria", "How many malaria cases and deaths were there according to the fact sheet?"),
    ("https://www.cdc.gov/flu/about/index.html", "What are the symptoms of flu according to the CDC?"),
    ("https://www.nasa.gov/missions/", "Which NASA missions are featured?"),
    ("https://www.esa.int/Science_Exploration/Space_Science", "Which space science missions are featured?"),
    ("https://www.nist.gov/pqcrypto", "Which post-quantum algorithms has NIST standardized?"),
    ("https://www.metoffice.gov.uk/weather/climate/climate-explained", "What is the difference between weather and climate?"),
    ("https://www.dwd.de/DE/klimaumwelt/klimawandel/klimawandel_node.html", "Was sagt der DWD zum Klimawandel in Deutschland?"),
    ("https://www.admin.ch/gov/de/start.html", "Welche Themen stehen auf der Startseite der Schweizer Bundesbehörden?"),
    ("https://www.oesterreich.gv.at/", "Welche Themen bietet das Portal oesterreich.gv.at?"),
    ("https://www.un.org/en/about-us/member-states", "How many member states does the UN have?"),
    ("https://www.imf.org/en/Publications/WEO", "What does the latest World Economic Outlook say about global growth?"),
    ("https://data.worldbank.org/indicator/NY.GDP.MKTP.CD", "Which countries have the largest GDP according to the page?"),
    ("https://www.oecd.org/en/topics/employment.html", "What does the OECD say about employment?"),
]:
    add("government", u, q)

# --- PDFs and papers (20)
for u, q in [
    ("https://arxiv.org/pdf/1706.03762", "What architecture does this paper propose and what BLEU score does it report on WMT 2014 English-German?"),
    ("https://arxiv.org/pdf/2005.14165", "How many parameters does the largest model in this paper have?"),
    ("https://arxiv.org/pdf/1810.04805", "What two pre-training tasks does BERT use?"),
    ("https://arxiv.org/abs/2307.09288", "What sizes of Llama 2 models were released?"),
    ("https://arxiv.org/abs/2106.09685", "What does LoRA freeze and what does it train?"),
    ("https://www.rfc-editor.org/rfc/rfc9293.pdf", "What does RFC 9293 specify and which RFC does it obsolete?"),
    ("https://arxiv.org/pdf/2312.00752", "What architecture does this paper propose and how does it compare to Transformers?"),
    ("https://www.who.int/publications/i/item/9789240086746", "What is this WHO publication about?"),
    ("https://www.ipcc.ch/report/ar6/syr/downloads/report/IPCC_AR6_SYR_SPM.pdf", "How much has global surface temperature risen according to the summary?"),
    ("https://meltdownattack.com/meltdown.pdf", "What does the Meltdown attack exploit and which processors are affected?"),
    ("https://nvlpubs.nist.gov/nistpubs/ir/2016/NIST.IR.8105.pdf", "What does NISTIR 8105 recommend about quantum-resistant cryptography?"),
    ("https://www.w3.org/TR/WCAG22/", "What are the new success criteria in WCAG 2.2?"),
    ("https://www.ietf.org/rfc/rfc2616.txt", "Which HTTP methods does RFC 2616 define?"),
    ("https://www.sec.gov/Archives/edgar/data/320193/000032019323000106/aapl-20230930.htm", "What was Apple's total net sales in fiscal 2023?"),
    ("https://abc.xyz/assets/investor/static/pdf/2023_alphabet_annual_report.pdf", "What was Alphabet's total revenue in 2023?"),
    ("https://www.tesla.com/sites/default/files/downloads/tesla_impact_report_2023.pdf", "What does Tesla report about emissions avoided?"),
    ("https://openreview.net/pdf?id=YicbFdNTTy", "What is the main contribution of this paper?"),
    ("https://proceedings.neurips.cc/paper_files/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf", "What is the title and main idea of this paper?"),
    ("https://spectreattack.com/spectre.pdf", "What do Spectre attacks exploit?"),
    ("https://datatracker.ietf.org/doc/pdf/rfc9000", "What is QUIC according to RFC 9000?"),
]:
    add("pdf-paper", u, q)

# --- forums and Q&A (15)
for u, q in [
    ("https://stackoverflow.com/questions/231767/what-does-the-yield-keyword-do-in-python", "What does yield do according to the accepted answer?"),
    ("https://stackoverflow.com/questions/927358/how-do-i-undo-the-most-recent-local-commits-in-git", "How do you undo the most recent local commit according to the top answer?"),
    ("https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array", "Why is processing a sorted array faster?"),
    ("https://unix.stackexchange.com/questions/4126/what-is-the-exact-difference-between-a-terminal-a-shell-a-tty-and-a-con", "What is the difference between a terminal, a shell, a tty and a console?"),
    ("https://superuser.com/questions/1192237/what-is-the-difference-between-sleep-and-hibernate", "What is the difference between sleep and hibernate?"),
    ("https://serverfault.com/questions/1471/what-is-the-difference-between-a-hostname-and-a-fully-qualified-domain-name", "What is the difference between a hostname and an FQDN?"),
    ("https://old.reddit.com/r/AskHistorians/top/?t=year", "What are the top questions in this subreddit this year?"),
    ("https://www.reddit.com/r/programming/top/?t=month", "What are the top posts this month?"),
    ("https://github.com/nodejs/node/issues/42868", "What is this issue about and what is its status?"),
    ("https://github.com/python/cpython/pull/100000", "What does this pull request change?"),
    ("https://discourse.mozilla.org/latest", "What topics are being discussed?"),
    ("https://forum.ubuntuusers.de/", "Welche Themen werden im Forum diskutiert?"),
    ("https://www.gutefrage.net/frage/wie-lange-ist-ein-ei-haltbar", "Wie lange ist ein Ei laut den Antworten haltbar?"),
    ("https://math.stackexchange.com/questions/1/what-does-it-mean-to-have-a-determinant-equal-to-zero", "What does a zero determinant mean?"),
    ("https://news.ycombinator.com/item?id=1", "What is this Hacker News item?"),
]:
    add("forum", u, q)

# --- JavaScript-heavy apps and dynamic pages (15)
for u, q in [
    ("https://quotes.toscrape.com/js/page/2/", "Which authors are quoted on this page?"),
    ("https://www.npmjs.com/package/react", "What is the latest version of react and how many weekly downloads does it have?"),
    ("https://pypi.org/project/requests/", "What is the latest version of requests and which Python versions does it support?"),
    ("https://crates.io/crates/serde", "What is the latest version of serde and how many downloads does it have?"),
    ("https://hub.docker.com/_/postgres", "Which tags of the postgres image are listed?"),
    ("https://www.youtube.com/@3blue1brown/about", "What is this channel about and how many subscribers does it have?"),
    ("https://x.com/nasa", "What does the NASA profile say and what are the latest posts?"),
    ("https://www.linkedin.com/company/microsoft/", "What does the Microsoft company page say about the company?"),
    ("https://www.instagram.com/natgeo/", "What does the National Geographic profile show?"),
    ("https://www.google.com/maps/place/Brandenburger+Tor", "What information does the page show about the Brandenburg Gate?"),
    ("https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF", "Which artist is this and what are their popular tracks?"),
    ("https://www.figma.com/pricing/", "What plans does Figma offer and what do they cost?"),
    ("https://www.notion.com/pricing", "What plans does Notion offer and what do they cost?"),
    ("https://vercel.com/pricing", "What plans does Vercel offer and what do they cost?"),
    ("https://www.cloudflare.com/plans/", "What plans does Cloudflare offer and what do they cost?"),
]:
    add("js-app", u, q)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cases.json")
json.dump(C, open(out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print(len(C), "cases ->", out)
