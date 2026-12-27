#!/usr/bin/env python3
"""Third blind set (written 2026-12-22, before the round-3 changes were measured): 150 public pages, none of them in the
first two sets, one question each, written WITHOUT running any compared tool on these pages. Only liveness was checked
with a plain HTTP status request; 404/410 URLs were replaced, blocked or slow sites stay in on purpose. No reference
answers: answers are judged blind. Do not tune a tool against this set before the measurement is reported."""
import json, os

C = []
def add(cat, url, q):
    C.append({"id": f"d-{len(C)+1:03d}", "category": cat, "url": url, "question": q})

for t, q in [
    ("Galápagos_Islands", "Where are the Galápagos Islands and what are they known for?"),
    ("Rosalind_Franklin", "What did Rosalind Franklin contribute to the discovery of DNA structure?"),
    ("Suez_Canal", "When was the Suez Canal opened and how long is it?"),
    ("Jupiter", "How many moons does Jupiter have and how long is its day?"),
    ("Mitochondrion", "What do mitochondria do in the cell?"),
    ("Roman_Empire", "Why did the Western Roman Empire fall?"),
    ("Linux", "Who created Linux and when was it first released?"),
    ("Smallpox", "When was smallpox eradicated and how?"),
    ("Machu_Picchu", "When was Machu Picchu built and why was it abandoned?"),
    ("Plate_tectonics", "What drives the movement of tectonic plates?"),
    ("Golden_Gate_Bridge", "How long is the Golden Gate Bridge and when did it open?"),
    ("Steam_engine", "How does a steam engine work and who improved it in the 18th century?"),
    ("Great_Wall_of_China", "How long is the Great Wall of China?"),
    ("Antibody", "What does an antibody do in the immune system?"),
    ("Iceland", "What is the population of Iceland?"),
]:
    add("encyclopedia", "https://en.wikipedia.org/wiki/" + t, q)
for t, q in [
    ("Zugspitzbahn", "Wie lang ist die Bayerische Zugspitzbahn und wann wurde sie eröffnet?"),
    ("Elbphilharmonie", "Was hat die Elbphilharmonie gekostet und wann wurde sie eröffnet?"),
    ("Johannes_Gutenberg", "Wofür ist Johannes Gutenberg bekannt?"),
    ("Dresden", "Wie viele Einwohner hat Dresden?"),
    ("Bundesverfassungsgericht", "Wie viele Richter hat das Bundesverfassungsgericht und wie werden sie gewählt?"),
]:
    add("encyclopedia-de", "https://de.wikipedia.org/wiki/" + t, q)

for u, q in [
    ("https://docs.python.org/3/library/contextlib.html", "How do you write a context manager with a generator function?"),
    ("https://docs.python.org/3/library/subprocess.html", "How do you capture the output of a command with subprocess.run?"),
    ("https://developer.mozilla.org/en-US/docs/Web/API/AbortController", "How do you cancel a fetch request with AbortController?"),
    ("https://developer.mozilla.org/en-US/docs/Web/CSS/position", "What is the difference between position absolute and fixed?"),
    ("https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control", "What does the no-cache directive mean compared with no-store?"),
    ("https://doc.rust-lang.org/book/ch10-03-lifetime-syntax.html", "Why does Rust need lifetime annotations?"),
    ("https://go.dev/blog/pipelines", "What is a pipeline in Go and how do you cancel one?"),
    ("https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/", "When should you use a StatefulSet?"),
    ("https://docs.docker.com/engine/storage/volumes/", "When should you use volumes instead of bind mounts?"),
    ("https://www.postgresql.org/docs/current/transaction-iso.html", "Which isolation levels does PostgreSQL support and how do they differ?"),
    ("https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/", "What is the difference between RDB and AOF persistence?"),
    ("https://git-scm.com/docs/git-bisect", "How do you find the commit that introduced a bug with git bisect?"),
    ("https://react.dev/reference/react/useReducer", "How does useReducer work and when does the reducer run twice?"),
    ("https://nodejs.org/api/stream.html", "What types of streams exist in Node.js?"),
    ("https://www.typescriptlang.org/docs/handbook/2/mapped-types.html", "What is a mapped type?"),
    ("https://fastapi.tiangolo.com/tutorial/background-tasks/", "How do you run a background task in FastAPI?"),
    ("https://docs.djangoproject.com/en/5.1/topics/db/transactions/", "How do you run code in an atomic transaction in Django?"),
    ("https://pandas.pydata.org/docs/user_guide/groupby.html", "What does split-apply-combine mean in pandas?"),
    ("https://nginx.org/en/docs/http/load_balancing.html", "Which load balancing methods does nginx support?"),
    ("https://www.rfc-editor.org/rfc/rfc6749.html", "Which grant types does OAuth 2.0 define?"),
    ("https://www.rfc-editor.org/rfc/rfc7519.html", "Which registered claim names does JWT define?"),
    ("https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/control-the-concurrency-of-workflows-and-jobs", "How do you cancel in-progress workflow runs with concurrency?"),
    ("https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker", "Which states does a circuit breaker have?"),
    ("https://wiki.archlinux.org/title/SSH_keys", "How do you generate an Ed25519 SSH key?"),
    ("https://sqlite.org/whentouse.html", "When should you use SQLite and when a client/server database?"),
]:
    add("docs", u, q)

for u, q in [
    ("https://www.ebay.com/b/Digital-Cameras/31388/bn_779", "Which digital cameras are listed and at what prices?"),
    ("https://www.ebay.de/b/Fahrraeder/177831/bn_1839701", "Welche Fahrräder werden angeboten und zu welchen Preisen?"),
    ("https://www.etsy.com/c/art-and-collectibles/prints", "What prints are shown and at what prices?"),
    ("https://www.amazon.de/gp/bestsellers/kitchen", "Welche Küchenprodukte sind Bestseller und was kosten sie?"),
    ("https://www.ikea.com/us/en/cat/office-chairs-20652/", "Which office chairs are listed and at what prices?"),
    ("https://www.ikea.com/de/de/cat/betten-bm003/", "Welche Betten werden angeboten und zu welchen Preisen?"),
    ("https://www.target.com/c/coffee-makers-kitchen-appliances/-/N-5xtr3", "Which coffee makers are listed and at what prices?"),
    ("https://www.newegg.com/Desktop-Graphics-Cards/SubCategory/ID-48", "Which graphics cards are listed and at what prices?"),
    ("https://www.aboutyou.de/c/maenner/schuhe-20345", "Welche Herrenschuhe werden gezeigt und zu welchen Preisen?"),
    ("https://www.alternate.de/SSD", "Welche SSDs werden angeboten und zu welchen Preisen?"),
    ("https://www.mediamarkt.de/de/category/smartphones-263.html", "Welche Smartphones werden angeboten und zu welchen Preisen?"),
    ("https://geizhals.de/?cat=hde7s", "Welche Festplatten werden verglichen und zu welchen Preisen?"),
    ("https://www.kleinanzeigen.de/s-kueche/c86", "Welche Küchenartikel werden inseriert und zu welchen Preisen?"),
    ("https://www.immowelt.de/liste/leipzig/wohnungen/mieten", "Welche Mietwohnungen in Leipzig werden angeboten und zu welchen Preisen?"),
    ("https://www.dm.de/make-up", "Welche Make-up-Kategorien und Produkte werden gezeigt?"),
    ("https://www.manufactum.de/zweijaehrige-blumen-aussaeen-c199225/", "Welche Produkte werden gezeigt und was kosten sie?"),
    ("https://www.uniqlo.com/us/en/women/outerwear-and-blazers", "Which jackets are listed and at what prices?"),
    ("https://www.patagonia.com/shop/mens-jackets-vests", "Which jackets are listed and at what prices?"),
    ("https://www.rei.com/c/sleeping-bags", "Which sleeping bags are listed and at what prices?"),
    ("https://www.allbirds.com/collections/mens", "Which men's shoes are listed and at what prices?"),
    ("https://frame.work/laptops", "Which Framework laptops are offered and what do they cost?"),
    ("https://www.raspberrypi.com/products/raspberry-pi-5/", "What are the specifications of the Raspberry Pi 5 and what does it cost?"),
    ("https://store.google.com/category/phones", "Which Pixel phones are offered and what do they cost?"),
    ("https://www.apple.com/de/shop/buy-ipad", "Welche iPad-Modelle gibt es und was kosten sie?"),
    ("https://books.toscrape.com/catalogue/category/books/travel_2/index.html", "Which travel books are listed and at what prices?"),
    ("https://www.humblebundle.com/store", "Which games are on sale and at what prices?"),
    ("https://www.thalia.de/kategorie/buecher-1/", "Welche Bücher werden empfohlen?"),
    ("https://www.hornbach.de/c/werkzeug-maschinen-werkstatt/S1301/", "Welche Werkzeugkategorien bietet Hornbach?"),
    ("https://www.lego.com/en-us/themes/star-wars", "Which LEGO Star Wars sets are shown and at what prices?"),
    ("https://www.vinted.de/catalog/5-herren", "Welche Herrenartikel werden angeboten und zu welchen Preisen?"),
]:
    add("shop", u, q)

for u, q in [
    ("https://www.bbc.com/news/science_and_environment", "What are the main science and environment stories on this page?"),
    ("https://www.theguardian.com/environment", "What are the main environment stories on this page?"),
    ("https://apnews.com/science", "What are the main science stories on this page?"),
    ("https://www.aljazeera.com/sports/", "What are the main sports stories on this page?"),
    ("https://www.dw.com/en/science/s-12526", "What are the main science stories on this page?"),
    ("https://t3n.de/", "Was sind die wichtigsten Meldungen auf der Startseite?"),
    ("https://www.tagesschau.de/wissen", "Was sind die wichtigsten Wissensmeldungen?"),
    ("https://www.zdfheute.de/politik", "Was sind die wichtigsten Politikmeldungen?"),
    ("https://www.deutschlandfunk.de/", "Welche Themen stehen auf der Startseite?"),
    ("https://www.derstandard.at/wissenschaft", "Was sind die wichtigsten Wissenschaftsmeldungen?"),
    ("https://www.srf.ch/news/wirtschaft", "Was sind die wichtigsten Wirtschaftsmeldungen?"),
    ("https://www.lemonde.fr/sciences/", "Quels sont les principaux articles de cette rubrique ?"),
    ("https://www.sciencenews.org/", "What are the main stories on the front page?"),
    ("https://arstechnica.com/science/", "What are the main science stories on this page?"),
    ("https://www.technologyreview.com/", "What are the main stories on the front page?"),
    ("https://hackaday.com/", "What are the latest posts on Hackaday?"),
]:
    add("news", u, q)

for u, q in [
    ("https://www.gov.uk/capital-gains-tax/rates", "What are the UK capital gains tax rates?"),
    ("https://www.gov.uk/register-to-vote", "Who can register to vote and what do you need?"),
    ("https://www.ssa.gov/oact/cola/cbb.html", "What is the current Social Security contribution and benefit base?"),
    ("https://www.cdc.gov/measles/about/index.html", "What are the symptoms of measles and how does it spread?"),
    ("https://www.bmwk.de/Navigation/DE/Home/home.html", "Welche Themen und Meldungen stehen auf der Startseite?"),
    ("https://www.bzga.de/", "Welche Themen zeigt die Startseite?"),
    ("https://www.umweltbundesamt.de/themen/luft", "Was sagt das Umweltbundesamt zur Luftqualität in Deutschland?"),
    ("https://www.bafin.de/DE/Startseite/startseite_node.html", "Welche Warnungen und Meldungen zeigt die BaFin auf der Startseite?"),
    ("https://www.arbeitsagentur.de/finanzielle-hilfen/arbeitslosengeld-anspruch-hoehe-dauer", "Wer hat Anspruch auf Arbeitslosengeld und wie hoch ist es?"),
    ("https://www.bundesbank.de/de/aufgaben/geldpolitik", "Welche Aufgaben hat die Bundesbank in der Geldpolitik?"),
    ("https://www.ecb.europa.eu/mopo/intro/html/index.en.html", "What is the primary objective of the ECB's monetary policy?"),
    ("https://www.europarl.europa.eu/about-parliament/en/organisation-and-rules/how-parliament-works", "How is the European Parliament organised?"),
    ("https://www.who.int/news-room/fact-sheets/detail/tuberculosis", "How many people fall ill with tuberculosis and how is it treated?"),
    ("https://www.jpl.nasa.gov/missions/", "Which missions does JPL list on this page?"),
    ("https://www.bls.gov/ces/", "What do the latest US employment figures say?"),
    ("https://www.usgs.gov/programs/earthquake-hazards", "What does the USGS Earthquake Hazards Program do?"),
    ("https://www.statistik.at/statistiken/bevoelkerung-und-soziales/bevoelkerung/bevoelkerungsstand/bevoelkerung-zu-jahres-/-quartalsanfang", "Wie viele Einwohner hat Österreich?"),
    ("https://www.oecd.org/en/topics/economic-outlook.html", "What does the OECD Economic Outlook project for global growth?"),
    ("https://www.epa.gov/ghgemissions/sources-greenhouse-gas-emissions", "Which sectors emit the most greenhouse gases in the US?"),
    ("https://www.nps.gov/yell/index.htm", "What does the Yellowstone page say about the park and current conditions?"),
]:
    add("government", u, q)

for u, q in [
    ("https://arxiv.org/pdf/1910.10683", "What is the text-to-text framework of T5?"),
    ("https://arxiv.org/pdf/1502.03167", "What problem does batch normalization solve according to this paper?"),
    ("https://arxiv.org/pdf/2106.09685", "How does LoRA reduce the number of trainable parameters?"),
    ("https://arxiv.org/pdf/1412.6980", "What are the default hyperparameters of Adam and what does the method do?"),
    ("https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf", "What does FIPS 204 specify?"),
    ("https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-207.pdf", "What are the tenets of zero trust according to NIST SP 800-207?"),
    ("https://www.rfc-editor.org/rfc/rfc9000.pdf", "What does RFC 9000 define and what are the main features of QUIC?"),
    ("https://bitcoin.org/bitcoin.pdf", "How does the paper propose to solve the double-spending problem?"),
    ("https://www.usenix.org/system/files/conference/usenixsecurity18/sec18-van_bulck.pdf", "What is Foreshadow and what does it attack?"),
    ("https://www.usenix.org/system/files/conference/osdi16/osdi16-abadi.pdf", "What is TensorFlow according to this paper?"),
    ("https://raft.github.io/raft.pdf", "What are the three subproblems into which Raft decomposes consensus?"),
    ("https://web.stanford.edu/~jurafsky/slp3/3.pdf", "What is an n-gram language model?"),
]:
    add("pdf-paper", u, q)

for u, q in [
    ("https://stackoverflow.com/questions/419163/what-does-if-name-main-do", "What does if __name__ == \"__main__\" do?"),
    ("https://stackoverflow.com/questions/4366730/how-do-i-check-if-a-string-contains-a-specific-word", "How do you check if a string contains a specific word in PHP?"),
    ("https://unix.stackexchange.com/questions/6/what-are-the-differences-between-su-sudo-s-sudo-i-sudo-su", "What are the differences between su, sudo -s and sudo -i?"),
    ("https://news.ycombinator.com/ask", "Which questions are being asked on this page?"),
    ("https://github.com/python/cpython/issues/88943", "What is this issue about and what is its status?"),
    ("https://github.com/golang/go/issues/43651", "What does this proposal suggest and what is its status?"),
    ("https://users.rust-lang.org/latest", "What topics are being discussed?"),
    ("https://lobste.rs/", "What are the top stories?"),
]:
    add("forum", u, q)

for u, q in [
    ("https://quotes.toscrape.com/js/page/5/", "Which authors are quoted on this page?"),
    ("https://www.npmjs.com/package/axios", "What is the latest version of axios and how many weekly downloads does it have?"),
    ("https://pypi.org/project/pandas/", "What is the latest version of pandas and what does the package do?"),
    ("https://hub.docker.com/_/redis", "How do you start a Redis instance with persistent storage using this image?"),
    ("https://crates.io/crates/tokio", "What is tokio and what is its latest version?"),
    ("https://www.youtube.com/@kurzgesagt/about", "What is this channel about and how many subscribers does it have?"),
    ("https://bsky.app/profile/nasa.gov", "What does the profile say and what are the latest posts?"),
    ("https://www.linkedin.com/company/siemens/", "What does the Siemens company page say about the company?"),
    ("https://www.canva.com/pricing/", "What plans does Canva offer and what do they cost?"),
    ("https://linear.app/pricing", "What plans does Linear offer and what do they cost?"),
    ("https://www.shopify.com/pricing", "What plans does Shopify offer and what do they cost?"),
    ("https://zoom.us/pricing", "What plans does Zoom offer and what do they cost?"),
    ("https://supabase.com/pricing", "What plans does Supabase offer and what do they cost?"),
    ("https://openrouter.ai/models", "Which models are listed and at what prices?"),
    ("https://huggingface.co/models", "Which models are trending on this page?"),
    ("https://www.wolframalpha.com/input?i=population+of+france", "What population of France does the page show?"),
    ("https://coinmarketcap.com/", "What are the prices of the top cryptocurrencies?"),
    ("https://www.marinetraffic.com/en/ais/details/ports/172", "What information does the page show about this port?"),
    ("https://excalidraw.com/", "What is Excalidraw and what can you do on this page?"),
]:
    add("js-app", u, q)

HERE = os.path.dirname(os.path.abspath(__file__))
seen = {c["url"] for s in ("blind", "blind2") for c in json.load(open(os.path.join(HERE, "..", s, "cases.json"), encoding="utf-8"))}
assert not [c["url"] for c in C if c["url"] in seen], [c["url"] for c in C if c["url"] in seen]
assert len({c["url"] for c in C}) == len(C)
json.dump(C, open(os.path.join(HERE, "cases.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(C), "cases")
