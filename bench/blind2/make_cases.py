#!/usr/bin/env python3
"""Second blind set (written 2026-12-21 after the first set had been used for error analysis): 150 public pages, none
of them in the first set, one question each, written WITHOUT running any compared tool on these pages. Only liveness
was checked with a plain HTTP status request; 404/410 URLs were replaced, blocked or slow sites stay in on purpose.
No reference answers: answers are judged blind. Do not tune a tool against this set."""
import json, os

C = []
def add(cat, url, q):
    C.append({"id": f"c-{len(C)+1:03d}", "category": cat, "url": url, "question": q})

for t, q in [
    ("Mount_Fuji", "How high is Mount Fuji and when did it last erupt?"),
    ("Nile", "How long is the Nile and which countries does it flow through?"),
    ("Albert_Einstein", "In which year did Einstein receive the Nobel Prize and for what?"),
    ("Mars", "How long is a day on Mars and what are its moons called?"),
    ("Panama_Canal", "When did the Panama Canal open and how long is it?"),
    ("Bitcoin", "When was the Bitcoin genesis block mined and what is the supply limit?"),
    ("Leonardo_da_Vinci", "When and where was Leonardo da Vinci born?"),
    ("World_Wide_Web", "Who invented the World Wide Web and in which year?"),
    ("Sahara", "How large is the Sahara?"),
    ("Eiffel_Tower", "How tall is the Eiffel Tower and when was it completed?"),
    ("Black_hole", "What is the event horizon of a black hole?"),
    ("Mount_Everest", "Who first reached the summit of Mount Everest and when?"),
    ("Olympic_Games", "Where will the 2028 Summer Olympics be held?"),
    ("Python_(missile)", "Which country developed the Python missile?"),
    ("CRISPR", "Who received the Nobel Prize for CRISPR gene editing and when?"),
]:
    add("encyclopedia", "https://en.wikipedia.org/wiki/" + t, q)
for t, q in [
    ("Rhein", "Wie lang ist der Rhein und wo entspringt er?"),
    ("Brandenburger_Tor", "Wann wurde das Brandenburger Tor gebaut und wer war der Architekt?"),
    ("Neuschwanstein", "Wer ließ Schloss Neuschwanstein bauen und ab wann?"),
    ("Hamburg", "Wie viele Einwohner hat Hamburg?"),
    ("Deutscher_Bundestag", "Wie viele Abgeordnete hat der Bundestag aktuell?"),
]:
    add("encyclopedia-de", "https://de.wikipedia.org/wiki/" + t, q)

for u, q in [
    ("https://docs.python.org/3/library/dataclasses.html", "How do you make a dataclass immutable?"),
    ("https://docs.python.org/3/library/pathlib.html", "How do you list all .txt files in a directory with pathlib?"),
    ("https://developer.mozilla.org/en-US/docs/Web/CSS/flex-wrap", "What values does flex-wrap accept?"),
    ("https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS", "What is a preflight request in CORS?"),
    ("https://doc.rust-lang.org/book/ch09-02-recoverable-errors-with-result.html", "What does the ? operator do in Rust?"),
    ("https://go.dev/blog/maps", "Is iteration order over a Go map defined?"),
    ("https://kubernetes.io/docs/concepts/configuration/secret/", "Are Kubernetes Secrets encrypted by default?"),
    ("https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/", "How do you set environment variables in Docker Compose?"),
    ("https://www.postgresql.org/docs/current/datatype-json.html", "What is the difference between json and jsonb?"),
    ("https://redis.io/docs/latest/commands/expire/", "What does EXPIRE return when the key does not exist?"),
    ("https://git-scm.com/docs/git-stash", "How do you stash untracked files?"),
    ("https://react.dev/reference/react/useMemo", "When should you use useMemo?"),
    ("https://nodejs.org/api/worker_threads.html", "How do you pass data to a worker thread?"),
    ("https://www.typescriptlang.org/docs/handbook/2/narrowing.html", "What is a type predicate?"),
    ("https://fastapi.tiangolo.com/tutorial/dependencies/", "How do you declare a dependency in FastAPI?"),
    ("https://flask.palletsprojects.com/en/stable/quickstart/", "How do you start the Flask development server?"),
    ("https://numpy.org/doc/stable/reference/generated/numpy.linspace.html", "What are the parameters of numpy.linspace?"),
    ("https://scikit-learn.org/stable/modules/cross_validation.html", "What is k-fold cross-validation?"),
    ("https://nginx.org/en/docs/http/ngx_http_limit_req_module.html", "How do you limit request rate in nginx?"),
    ("https://www.rfc-editor.org/rfc/rfc7231", "Which status code means the resource has moved permanently?"),
    ("https://www.rfc-editor.org/rfc/rfc6455", "How does the WebSocket opening handshake work?"),
    ("https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/managing-the-forking-policy-for-your-repository", "Who can change the forking policy?"),
    ("https://learn.microsoft.com/en-us/powershell/scripting/overview", "What is PowerShell?"),
    ("https://wiki.archlinux.org/title/Systemd", "How do you enable a systemd service at boot?"),
    ("https://tldp.org/LDP/abs/html/loops1.html", "How do you write a for loop in Bash?"),
]:
    add("docs", u, q)

for u, q in [
    ("https://www.ebay.com/b/Smartphones/9355/bn_320094", "Which smartphones are listed and at what prices?"),
    ("https://www.ebay.de/b/Laptops/175672/bn_1618754", "Welche Laptops werden angeboten und zu welchen Preisen?"),
    ("https://www.etsy.com/c/home-and-living/kitchen-and-dining", "What kitchen products are shown and at what prices?"),
    ("https://www.amazon.com/s?k=usb+c+cable", "Which USB-C cables are listed and at what prices?"),
    ("https://www.ikea.com/us/en/cat/desks-20649/", "Which desks are listed and at what prices?"),
    ("https://www.ikea.com/de/de/cat/sofas-fu003/", "Welche Sofas werden angeboten und zu welchen Preisen?"),
    ("https://www.bestbuy.com/site/all-laptops/pc-laptops/pcmcat247400050000.c", "Which laptops are listed and at what prices?"),
    ("https://www.walmart.com/browse/tvs/3944_1060825_447913", "Which TVs are listed and at what prices?"),
    ("https://www.zalando.de/damenschuhe/", "Welche Schuharten und Marken werden gezeigt?"),
    ("https://www.otto.de/moebel/sofas-couches/", "Welche Sofas werden angeboten und zu welchen Preisen?"),
    ("https://www.saturn.de/de/category/tv-354.html", "Welche Fernseher werden angeboten und zu welchen Preisen?"),
    ("https://www.idealo.de/preisvergleich/ProductCategory/16073.html", "Welche Produkte werden verglichen und zu welchen Preisen?"),
    ("https://www.kleinanzeigen.de/s-autos/c216", "Welche Autos werden inseriert und zu welchen Preisen?"),
    ("https://www.mobile.de/auto/volkswagen-golf.html", "Welche Informationen zum VW Golf zeigt die Seite?"),
    ("https://www.autoscout24.com/lst/bmw/3-series", "Which BMW 3 Series cars are listed and at what prices?"),
    ("https://www.booking.com/city/fr/paris.html", "What does the page say about hotels in Paris and their prices?"),
    ("https://www.newegg.com/p/pl?d=ssd", "Which SSDs are listed and at what prices?"),
    ("https://www.target.com/c/tvs-home-theater/-/N-5xtdj", "Which TVs are listed and at what prices?"),
    ("https://www.homedepot.com/b/Appliances-Refrigerators/N-5yc1vZc3pi", "Which refrigerators are listed and at what prices?"),
    ("https://www.lowes.com/pl/power-tools/drills/4294607710", "Which drills are listed and at what prices?"),
    ("https://www.rei.com/c/tents", "Which tents are listed and at what prices?"),
    ("https://www.decathlon.com/collections/tents", "Which tents are listed and at what prices?"),
    ("https://www.conrad.de/de/o/raspberry-pi-0814093.html", "Welche Raspberry-Pi-Produkte werden angeboten?"),
    ("https://www.alternate.de/Grafikkarten", "Welche Grafikkarten werden angeboten und zu welchen Preisen?"),
    ("https://www.cyberport.de/notebooks.html", "Welche Notebooks werden angeboten und zu welchen Preisen?"),
    ("https://www.apple.com/de/shop/buy-mac/macbook-air", "Welche MacBook Air Modelle gibt es und was kosten sie?"),
    ("https://www.dell.com/en-us/shop/laptops/ar/8605", "Which Dell laptops are listed and at what prices?"),
    ("https://www.lenovo.com/us/en/laptops/thinkpad/", "Which ThinkPad series are shown?"),
    ("https://www.steampowered.com/specials", "Which games are on sale and at what discounts?"),
    ("https://www.gog.com/en/games", "Which games are shown and at what prices?"),
]:
    add("shop", u, q)

for u, q in [
    ("https://www.bbc.com/news/world", "What are the main world stories on this page?"),
    ("https://www.theguardian.com/technology", "What are the main technology stories on this page?"),
    ("https://apnews.com/hub/technology", "What are the main technology stories on this page?"),
    ("https://www.engadget.com/", "What are the main stories on the front page?"),
    ("https://www.tomshardware.com/news", "What are the latest news items?"),
    ("https://www.computerbase.de/", "Was sind die wichtigsten Meldungen auf der Startseite?"),
    ("https://www.tagesschau.de/inland", "Was sind die wichtigsten Inlandsmeldungen?"),
    ("https://www.sueddeutsche.de/wissen", "Was sind die wichtigsten Wissensmeldungen?"),
    ("https://www.faz.net/aktuell/technik-motor/", "Was sind die wichtigsten Meldungen aus Technik und Motor?"),
    ("https://www.nzz.ch/technologie", "Was sind die wichtigsten Technologie-Meldungen?"),
    ("https://www.cnbc.com/technology/", "What are the main technology stories on this page?"),
    ("https://www.politico.eu/", "What are the main stories on the front page?"),
    ("https://www.sciencedaily.com/news/computers_math/", "What are the latest computer science news?"),
    ("https://phys.org/", "What are the main science stories on the front page?"),
    ("https://lwn.net/", "What are the main articles on the front page?"),
]:
    add("news", u, q)

for u, q in [
    ("https://www.gov.uk/income-tax-rates", "What are the UK income tax rates and bands?"),
    ("https://www.gov.uk/state-pension-age", "How do you find out your State Pension age?"),
    ("https://www.ssa.gov/benefits/retirement/planner/agereduction.html", "At what age do you get full retirement benefits?"),
    ("https://travel.state.gov/content/travel/en/passports/how-apply/fees.html", "How much does a US passport book cost?"),
    ("https://www.bundesgesundheitsministerium.de/", "Welche Themen stehen auf der Startseite?"),
    ("https://www.bmas.de/DE/Arbeit/Arbeitsrecht/Mindestlohn/mindestlohn.html", "Wie hoch ist der gesetzliche Mindestlohn?"),
    ("https://www.bundesnetzagentur.de/DE/Home/home_node.html", "Welche Meldungen zeigt die Startseite der Bundesnetzagentur?"),
    ("https://www.umweltbundesamt.de/themen", "Welche Themen behandelt das Umweltbundesamt?"),
    ("https://www.statistik.at/statistiken/bevoelkerung-und-soziales/bevoelkerung/bevoelkerungsstand", "Wie viele Einwohner hat Österreich?"),
    ("https://www.bfs.admin.ch/bfs/de/home/statistiken/bevoelkerung.html", "Wie viele Einwohner hat die Schweiz?"),
    ("https://ec.europa.eu/eurostat/web/main/home", "Which statistics are featured on the Eurostat home page?"),
    ("https://www.europarl.europa.eu/news/en", "What are the latest news items of the European Parliament?"),
    ("https://www.ecb.europa.eu/euro/banknotes/html/index.en.html", "Which euro banknote denominations exist?"),
    ("https://www.federalreserve.gov/monetarypolicy/openmarket.htm", "What is the current target range for the federal funds rate?"),
    ("https://www.bls.gov/cpi/", "What was the latest CPI change according to the page?"),
    ("https://www.census.gov/popclock/", "What is the current US population estimate?"),
    ("https://www.nhs.uk/conditions/flu/", "What are the symptoms of flu according to the NHS?"),
    ("https://www.rki.de/DE/Home/home_node.html", "Welche Themen stehen auf der Startseite des RKI?"),
    ("https://www.esa.int/About_Us/Corporate_news", "What are the latest ESA corporate news?"),
    ("https://www.noaa.gov/news", "What are the latest NOAA news items?"),
]:
    add("government", u, q)

for u, q in [
    ("https://arxiv.org/pdf/2203.02155", "What method does this paper introduce for aligning language models with human feedback?"),
    ("https://arxiv.org/pdf/2201.11903", "What is chain-of-thought prompting according to this paper?"),
    ("https://arxiv.org/pdf/1512.03385", "What is the main idea of residual learning in this paper?"),
    ("https://arxiv.org/abs/2304.08485", "What is LLaVA and what does it combine?"),
    ("https://arxiv.org/abs/2310.06825", "What is Mistral 7B and how does it compare to Llama 2 13B?"),
    ("https://www.rfc-editor.org/rfc/rfc9110.pdf", "What does RFC 9110 define and which RFCs does it obsolete?"),
    ("https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.203.pdf", "What does FIPS 203 specify?"),
    ("https://www.bitcoin.org/bitcoin.pdf", "What problem does the Bitcoin paper solve and how?"),
    ("https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/", "What is MapReduce according to this publication page?"),
    ("https://www.cs.cmu.edu/~crary/819-f09/Hoare69.pdf", "What does Hoare's paper propose?"),
]:
    add("pdf-paper", u, q)

for u, q in [
    ("https://stackoverflow.com/questions/1132941/least-astonishment-and-the-mutable-default-argument", "Why do mutable default arguments behave unexpectedly in Python?"),
    ("https://stackoverflow.com/questions/2003505/how-do-i-delete-a-git-branch-locally-and-remotely", "How do you delete a git branch locally and remotely?"),
    ("https://stackoverflow.com/questions/111102/how-do-javascript-closures-work", "How do JavaScript closures work according to the top answer?"),
    ("https://askubuntu.com/questions/1167/how-do-i-change-the-hostname-without-a-restart", "How do you change the hostname without a restart?"),
    ("https://softwareengineering.stackexchange.com/questions/12401/be-liberal-in-what-you-accept-or-not", "What do the answers say about the robustness principle?"),
    ("https://old.reddit.com/r/linux/top/?t=month", "What are the top posts this month?"),
    ("https://github.com/rust-lang/rust/issues/44265", "What is this issue about and what is its status?"),
    ("https://github.com/microsoft/vscode/issues/1", "What is this issue about?"),
    ("https://discuss.python.org/latest", "What topics are being discussed?"),
    ("https://forum.golem.de/", "Welche Themen werden diskutiert?"),
]:
    add("forum", u, q)

for u, q in [
    ("https://quotes.toscrape.com/js/page/3/", "Which authors are quoted on this page?"),
    ("https://www.npmjs.com/package/express", "What is the latest version of express and how many weekly downloads does it have?"),
    ("https://pypi.org/project/numpy/", "What is the latest version of numpy?"),
    ("https://hub.docker.com/_/nginx", "Which tags of the nginx image are listed?"),
    ("https://www.youtube.com/@veritasium/about", "What is this channel about and how many subscribers does it have?"),
    ("https://x.com/github", "What does the GitHub profile say and what are the latest posts?"),
    ("https://www.linkedin.com/company/google/", "What does the Google company page say about the company?"),
    ("https://www.tiktok.com/@nasa", "What does the NASA TikTok profile show?"),
    ("https://www.slack.com/pricing", "What plans does Slack offer and what do they cost?"),
    ("https://www.atlassian.com/software/jira/pricing", "What plans does Jira offer and what do they cost?"),
    ("https://www.dropbox.com/plans", "What plans does Dropbox offer and what do they cost?"),
    ("https://www.netlify.com/pricing/", "What plans does Netlify offer and what do they cost?"),
    ("https://www.digitalocean.com/pricing/droplets", "What does the cheapest Droplet cost?"),
    ("https://www.hetzner.com/cloud", "What does the cheapest Hetzner cloud server cost?"),
    ("https://www.wolframalpha.com/input?i=distance+earth+moon", "What distance between Earth and Moon does the page show?"),
    ("https://www.openstreetmap.org/relation/62422", "What place is this and what information does the page show?"),
    ("https://www.imdb.com/title/tt0111161/", "What is the rating of this film and who directed it?"),
    ("https://www.goodreads.com/book/show/5907.The_Hobbit", "What is the average rating of The Hobbit on this page?"),
    ("https://www.weather.gov/", "What does the National Weather Service home page show?"),
    ("https://www.flightradar24.com/data/airports/fra", "What information does the page show about Frankfurt airport?"),
]:
    add("js-app", u, q)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cases.json")
json.dump(C, open(out, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print(len(C), "cases ->", out)
