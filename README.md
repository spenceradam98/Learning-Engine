# Learning Engine

A personal adaptive tutor for the modules (class subjects) on your music course. It starts with:

- **MIDI**: theory, protocol and practical use in DAWs
- **Applied sound principles**: acoustics, signal processing, psychoacoustics
- **Live sound practices**: PA setup, mic placement, gain staging, feedback management
- **Music business and marketing**, **Creative project labs** and **Music composition**
- **Your own modules**: add any class subject, with your course notes to guide the questions
- **My learning**: a separate tab for things you're teaching yourself, from a whole subject down to one focused concept
- **Your college assignments**, each filed in its module's folder: paste in a brief, learn the concepts it needs, get writing coaching, and quiz yourself on it

It runs **online in Chrome** (nothing to install, easy to share), or on your Mac in the **terminal**. The AI can be a **free online API** or a **local model** (fully offline, Mac only).

## Use it online (no Terminal needed)

Open **https://spenceradam98.github.io/Learning-Engine/** in Chrome.

1. It works straight away: no account, no key. Pick a topic and start a quiz. The app uses a free AI automatically (see **Choosing the AI** below).
2. To install it like an app, click the install icon at the right of Chrome's address bar, or the **Install app** button at the top of the page.
3. To share it, send people the link above (it's also under Settings, with a **Copy link** button).

Good to know:

- Nobody needs an account. Anyone who adds their own key (optional, under Settings > Advanced) keeps it in their own browser; it is never put on the website or shared.
- **Your work saves automatically in your browser**: progress, question banks, assignments, drafts, notes and lessons. Nobody else can see it. It stays on that computer and in that browser, so use **Settings > Download a backup** now and then, and **Restore from a backup** to move it to another computer.
- If the AI says it's busy, the app waits and tries again a few times by itself. If it still fails, wait a minute or pick another model or service in Settings.

### Choosing the AI

In **Settings > Choose your AI**:

| Option | Setup | Privacy | Speed and quality |
|---|---|---|---|
| **Automatic** (default) | None | Uses the most private option available | Picks Chrome's built-in AI, then the private AI if downloaded, then the free shared AI, and switches if one fails |
| **Chrome's built-in AI** | None, on computers that have it | Stays on your computer | Good and fast, but needs a recent Chrome on a newer computer (macOS 13+ or Windows 10/11, 16 GB memory) |
| **Free shared AI** (Pollinations) | None | Text is sent to Pollinations, a free third-party service | Slow: about one request every 45 seconds per person. No guarantee it stays available |
| **Private AI on this computer** | One-time download, about 1 GB | Stays on your computer, works offline | Needs WebGPU (recent Chrome, most computers from about 2016). Simpler, less accurate answers |
| **Your own free key** (Gemini, Groq, OpenRouter) | About a minute, needs an account | Text is sent to that service | Fastest and most reliable |

### Putting it online (Adam, one time only)

The app is published by GitHub for free whenever the `main` branch changes. Turn this on once:

1. Open https://github.com/spenceradam98/Learning-Engine/settings/pages
2. Under **Build and deployment > Source**, choose **GitHub Actions**. (Nothing else to fill in.)
3. Open the **Actions** tab, click **Publish the app**, then **Run workflow** (or just merge a change into `main`).
4. After about a minute the site is live at the link above.

Built for a 2014 Intel MacBook Pro on macOS 11 with its built-in Python 3.8. The only dependencies are `requests` and `rich`.

---

## 1. Install (once)

Open **Terminal** and run:

```bash
cd ~
git clone https://github.com/spenceradam98/Learning-Engine.git learning-engine
cd learning-engine
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

Each time you open a new Terminal window, run `cd ~/learning-engine && source .venv/bin/activate` first.

## 2. Choose your AI

You need **one** of these. You can switch at any time.

### Option A: Free online API (quickest to set up, fast)

1. Get a free API key. **Groq** is the fastest and easiest:
   - Groq: https://console.groq.com/keys
   - Google Gemini: https://aistudio.google.com/apikey
   - OpenRouter: https://openrouter.ai/keys (use a model whose name ends in `:free`)
2. Run `python main.py setup`, pick the provider and paste your key. It then shows the
   models that provider currently offers, so you can pick one instead of typing a name.
3. Run `python main.py check` to confirm it works.

Your key is saved in `settings.json` in this folder. That file is never committed to git.
With an online provider, your questions and any assignment text you paste are sent to that service.
Free tiers have rate limits. If you see a "rate limit" message, wait a minute.
Free model names change over time. If you get "doesn't know the model", run `setup` again and pick a current one from the list.
If a service says it's busy (HTTP 503) or slow down (429), the app waits and retries up to three times automatically.

### Option B: Local model (offline, private, slower)

This builds [llama.cpp](https://github.com/ggml-org/llama.cpp) and downloads Qwen2.5 7B Instruct (Q4_K_M, about 4.7 GB). With 16 GB of RAM that fits comfortably.

```bash
xcode-select --install          # only if you don't already have Apple's command line tools
bash scripts/setup_llama.sh     # builds llama-server and downloads the model (allow 20-40 min)
```

Then, **every time** you want to use the engine, start the model in its own Terminal window and leave it open:

```bash
cd ~/learning-engine
bash scripts/start_llm.sh
```

Wait until it prints `server is listening`. Then, in another window, run `python main.py check`.

**Speed:** on a 2014 MacBook Pro, the 7B model writes roughly 2–4 words per second, so making one quiz question takes 30–60 seconds. Generate questions ahead of time (see below) so quizzes don't wait. For about twice the speed, use the 3B model:

```bash
bash scripts/setup_llama.sh 3b
bash scripts/start_llm.sh 3b
```

If you used `setup` to pick an online API, run `python main.py setup` and choose **Local model** to switch back.

## 3. Use it

### In Chrome

```bash
python main.py web
```

Chrome opens at **http://localhost:5050**. This is the same app as the online version, with one extra: you can choose the **local model**. Leave the Terminal window open while you use it, and press Ctrl+C there to stop.
The app only listens on your own Mac, so nobody else on your network can open it.

The browser app keeps its own copy of your work in Chrome, and asks for your key once in Settings. To bring in work you saved with the terminal version (or the older browser version), open **Settings** and click **Bring in my saved work from this computer's app folder**.

### In the terminal

```bash
python main.py                  # menu with every option
```

Or run commands directly:

| Command | What it does |
|---|---|
| `python main.py generate midi` | Make 10 new questions on a topic (`midi`, `sound`, `live`). Add `-n 5` for a different count or `--level 3` to fix the difficulty |
| `python main.py quiz live` | Adaptive quiz from the question bank. Add `-n 20` for a longer quiz |
| `python main.py due` | Spaced-repetition review: only the questions due today |
| `python main.py backup` / `restore <file>` | Save all your work to one file, or restore it. The file also works in the online app |
| `python main.py review` | Review weak spots across all topics, with an AI study plan. Add a topic to narrow it down, or `--no-plan` to skip the plan |
| `python main.py topics` | Question counts, levels and accuracy |
| `python main.py assignment add` | Paste in a new assignment brief and rubric, and choose which module's folder it goes in |
| `python main.py assignment list` | Your assignments and their ids, grouped by module folder |
| `python main.py assignment learn <id>` | Learn the key concepts the assignment needs, with follow-up questions |
| `python main.py assignment write <id>` | Writing coach: plan, hints when you're stuck, feedback on your draft |
| `python main.py assignment quiz <id>` | Adaptive quiz on that assignment's concepts |
| `python main.py setup` / `check` | Choose the AI and test the connection |

When the terminal asks you to paste text, paste it, type `END` on its own line, and press Enter.

## How it adapts

- Every topic has a level from 1 (beginner) to 5 (expert). You start at 2.
- **3 correct in a row** moves you up a level.
- **2 wrong in a row** moves you down a level, and the AI re-teaches the concept you missed.
- After each answer you say how sure you were (guess, fairly sure or certain). Each subtopic gets a confidence score from your answers. Being wrong when you were certain lowers it the most.
- **Weak spots** lists subtopics below 60%, your recently missed questions and a study plan.
- Quizzes prefer questions you haven't seen, sometimes bring back ones you got wrong, and lean towards your weakest subtopics.
- If the bank runs out at your level, a new question is made on the spot.
- **Spaced review:** every question you answer is scheduled to come back. Miss it and it's due again today; get it right (and not by guessing) and it comes back after 1, 3, 7, 14, then 30 days. The **Today** panel shows your daily streak, how many you've answered today and what's due.

## Modules: one folder per class subject

Open the **Modules** tab. Each module is a folder with its own questions, progress, spaced review, notes and assignments, so nothing mixes between subjects.

- **Add a module**: give it a name, and optionally a short description and your course notes or syllabus. The questions follow your notes. Leave the subtopics blank and the AI suggests some.
- **Open a module** to quiz it, review what's due, make questions, edit it, write your own notes (they save as you type), or **Download this folder** as a .zip.
- **Assignments live inside a module.** Add an assignment from inside the module it belongs to. You can move it to another module from its **Brief** tab.
- **Deleting a module** deletes its questions and progress, but never its assignments: they move to the **General** folder.
- The starter modules can be renamed, edited or deleted like any other. Assignments you saved before modules existed are in **General**.
- **Settings > Download everything as folders (.zip)** gives you one folder per module, each with its notes and its own assignments.

## Lessons, notes, listening and themes

- **Learn tab:** press **Teach me** on as many key concepts as you like. Each lesson stays open under its concept, so opening another never wipes the one you were reading. Ask follow-up questions under each lesson.
- **Interactive lessons:** **Teach me** now teaches in 3 to 5 short steps. After each step there's a quick check question, and the next step appears only when you've answered (or skipped) it, so you go at your own pace. It ends with a recap and your score. If the AI can't produce a step-by-step lesson, you get a normal lesson instead.
- **Save to my notes** copies a lesson (and its follow-ups) into the assignment's **My notes** tab, where you can edit it. Press it again after a follow-up and only the new part is added. "Teach me again" warns you first if the lesson isn't in your notes yet.
- **Teach all** (above the concepts) teaches every key concept that doesn't have a lesson yet, one after another, with a progress bar. Each concept still gets its own step-by-step lesson, saved under it as soon as it's ready, so you can open and work through one while the rest are being made, or even switch tabs or assignments. If one fails it's tried again a couple of times, then skipped; press the button again later to carry on (it skips concepts that already have a lesson). **Stop after this concept** stops cleanly. **Save all lessons to my notes** then puts every lesson into **My notes**, in the order of the concepts, adding only what isn't there yet, and **▶ Listen to all lessons** reads them all aloud. With the free shared AI it waits about 30 seconds between concepts, because that service allows only about one request every 45 seconds.
- **Quiz answers into notes:** after each quiz answer, **📝 Add to my notes** saves the question, the right answer, what you picked and the explanation. It goes to the notes of the module or assignment you're quizzing. At the end of a quiz you can add all the ones you missed, or every question, in one click. Each question is only added once.
- **Listen:** lessons, notes, briefs, AI feedback and quiz answers have a **▶ Listen** button. A player at the bottom keeps going while you move around the app, with pause, skip, a teacher picker and speed. Choose your teacher's voice and speed in **Settings > Listen**. In **Teach it** mode (the default), the AI first reads the text through and turns it into a spoken lesson. It adds natural pauses, stresses the key points (said a little slower) and ends with a short recap. Speaking starts as soon as the first lines are ready, and a lesson you've heard before starts straight away. **Read it as written** starts immediately, still pausing at headings and lists and stressing bold points, and it's used automatically when no AI is available. It uses the voices already on your computer and in Chrome: free, no account, no setup. To get more voices on a Mac, go to System Preferences > Accessibility > Spoken Content > System Voice > Customize.
- **Themes:** pick one of 16 themes (light, dark, Studio desk, Neon club, Synthwave, Vinyl café, Paper, High contrast and more) and a text size in **Settings > Look**.

## My learning: modules for your own learning

The **My learning** tab is kept apart from your college **Modules**. Use it for anything you want to learn for yourself, from a whole subject down to **one focused concept** (for example *Sidechain compression* or *Reading a balance sheet*).

- **Add something to learn**: give it a name, and optionally a short description and any notes or sources you want it to follow. Leave the subtopics blank and the AI suggests some.
- Each one works like a college module: **Topics** tabs with key concepts and **Teach me** lessons, quizzes, spaced review, **Videos and links**, your own notes and **Download this folder**. Assignments and class slides are left out, since they're for college.
- The AI treats it as self-study, not a music course, so lessons and examples fit whatever the subject is.
- In the **Quiz me** and **Generate** lists they're under **My learning**. In **Download everything as folders (.zip)** they're in a `My learning` folder.
- To move a module between **Modules** and **My learning**, open it, click **Edit** and change **Show it in**.

## Topics: divide a module into tabs

Inside a module, the **Topics** section lets you split the module into the areas you're studying (for example *Copyright*, *Royalties*, *Marketing*). Each topic has its own tab with its own **key concepts** and its own **notes**. Topics are optional: a module without any works exactly as before.

- **Make topics:** click **＋ Add a topic** and give it a name (and, if you like, a line on what it covers). Or click **Suggest topics with AI**: it reads the module's description, course notes, subtopics, classes, notes and assignments, and suggests topics for you to tick. **Make topics from my subtopics** turns the module's subtopics into topics without the AI.
- **Manage tabs:** click a tab to open it. **◀ ▶** move it left or right, **Rename** changes its name or description, and **Delete** removes it with its concepts, lessons and notes (it asks first).
- **Key concepts:** add your own, or click **Suggest key concepts with AI**. Each one has **Teach me** (the same step-by-step lessons as assignments, with follow-up questions and **Listen**), **▶ Videos**, **Move to...** another topic (its lesson goes with it), and **✕** to remove it. **Teach all** teaches every concept in the topic that has no lesson yet.
- **Notes:** each topic has its own notes, saved as you type. **Save to this topic's notes** adds a lesson to them.
- **Move what you already have into a topic:**
  - In **My notes for this module**, highlight some text, pick a topic and click **Move to topic**: the text leaves the module notes and goes to the end of that topic's notes.
  - In an assignment's lesson, **Add to a module topic** copies that key concept and its lesson into a topic (it stays in the assignment too).
  - In a class, **Add these notes to a topic** copies the class notes to the end of a topic's notes.
- Topics are in your backups and in **Download this folder**, under `Topics`, one file per topic in tab order.

## Making slides

The **Slides** tab (and an assignment's presentation) makes designed slides, like a PowerPoint deck, not just text boxes:

- **Layouts:** title slide, section headers, title and points (with sub-points), two columns, diagrams, key numbers, quotes, big pictures and a closing slide. The AI picks the layout that suits each slide, and you can change any slide's layout yourself.
- **Diagrams:** the AI draws a flow (steps or a signal chain), cycle, tree, layers or timeline when one helps. They're real shapes and arrows, so you can edit them in the app or in PowerPoint.
- **Designs:** seven colour themes with matching fonts. The AI suggests one, and **Design** at the top changes the whole deck.
- **Pictures:** the AI suggests a picture where one helps and finds it in free libraries (Openverse and Wikimedia Commons). On any slide you can also search those yourself, open **Google Images** or **Pinterest** in a new tab (copy a picture there, then paste it onto the slide), drag a picture file onto the slide, or **Upload my own**. Google and Pinterest can't be searched inside the app: Pinterest has no public search for other apps, and Google's image search API is closed to new users and shuts down on 1 January 2027.
- **Download PowerPoint** gives a .pptx that looks the same as the app, with speaker notes, editable titles and points, and the theme's colours and fonts, so new slides you add in PowerPoint match.

## Classes: turn your teacher's slides into notes

Each module has a **Classes** section, kept apart from its assignments. Add one class at a time: give it a name, add the slides, and click **Make notes**. The AI explains what each slide is getting at, gives a real example, and lists questions your teacher is likely to ask. Under any slide you can type what was said in class (now or later), and the notes include it. Each class keeps its own notes, which you can edit and listen to, and they're in the module's download folder under `Classes`.

How to get the slides in:

- **Pitch (pitch.com) links can't be read directly.** The app runs in your browser, browsers don't let one website read another, and Pitch only draws the slides inside its own page. Paste the link anyway: it's kept with the notes and the app shows you what to do next.
- **PDF (best):** open the deck in Pitch and use its download button, if your teacher has allowed downloads. Text is read straight from the PDF.
- **Screenshots:** take one per slide (on a Mac, Cmd+Shift+4 and drag over the slide) and add them all at once. They're read in the order you took them. The words are read on your computer with text recognition, which downloads about 10 MB the first time.
- **Paste:** copy the slide text and put `---` between slides.
- **PowerPoint (.pptx):** add the file as it is. The slide text and the speaker notes are read on your computer, in the deck's order (hidden slides are skipped). Keynote and Google Slides decks: export or download them as PowerPoint first. Old `.ppt` files need saving as `.pptx` or PDF.

### Class slides in an assignment

At the top of an assignment, use **＋ Attach class slides** to pick any of the module's classes. They show in the assignment's **Learn** tab (with their notes, a Listen button and a link back to the class), and the AI uses their notes, as background from class, in the assignment's lessons, to-do list, writing coach and videos and links. It always uses the class's latest notes. Click **×** to take them off. Moving the assignment to another module takes off its classes.

## To-do lists from the brief

Open an assignment and go to its **To-do list** tab.

- **Make my to-do list from the brief**: the AI reads the brief (and rubric) and makes one task for each criterion or requirement, in a sensible order, ending with checking and handing in.
- **Apps the brief requires get their own task.** If the brief says to use Padlet, Chrome Music Lab (Song Maker and so on), BandLab, Soundtrap, MuseScore, Noteflight, Google Classroom or similar, the list says what to do there, with the app's name as a tag. The app also lists every app the brief mentions at the top, and adds a task for any the AI missed.
- **Tick tasks off** as you go. The tab shows how many are done, for example "To-do list (3/8)".
- **Edit it:** click a task's text to change it, use ↑ ↓ to reorder, ✕ to delete, and type in the box to add your own. **Remove ticked tasks** tidies up.
- **Update from the brief** makes the list again. Tasks you've ticked, added or edited are always kept; only untouched AI tasks are replaced.
- If the AI isn't working, **Make a basic list without the AI** turns the brief's own bullet and numbered points into tasks.
- The list is saved with the assignment, goes into backups, and is in **Download my work for this assignment**. **▶ Listen** reads out what's still to do.

The app doesn't open your Padlet boards; it reminds you what the brief says to do on them.

## Videos and links: recommended lessons

Each module has a **Videos and links** card, and each assignment has a **Videos & links** tab.

- **Recommended searches.** Each topic has a **▶ YouTube** button, plus Wikipedia, Khan Academy and Google Scholar. These are search links, not individual videos: the AI can make up video addresses that don't exist, so it only suggests *what to search for*, and every link opens real, current results. Without the AI they come from the module's subtopics (or the assignment's key concepts); **Suggest with AI** tailors them to your notes, classes and assignment briefs (for an assignment: the brief, rubric and to-do list).
- **Per task.** Every to-do task has a **▶ Find a lesson** link. After **Suggest with AI** on the assignment, each task gets a search written for it; edit a task and its link follows the new wording.
- **Per concept.** Each key concept on the Learn tab has a **▶ Videos** button.
- **My saved links.** Found a good video or page? Save it (web address, title, note) to the module or assignment. Edit or delete it any time. Saved links are in backups and in the .zip folders.
- **Optional: actual videos.** Add a free YouTube Data API key in **Settings > YouTube videos** and each topic gets **Show top videos**, listing real videos from YouTube's own search that you can save in one click. The key stays in this browser and is never put in backups.

## Assignments: coaching, not ghost-writing

The writing coach is built to help you write **your own** assignment. It explains concepts, suggests a structure as headings with guiding questions, gives hints when you're stuck, and gives feedback on your draft against the brief and rubric. It's instructed never to write paragraphs of the assignment for you or rewrite your text.

Each assignment also gets its own question bank and progress, so you can quiz yourself on what it needs.

## Your data

In the browser app (online or `python main.py web`), everything is saved in Chrome's storage for that site. Use **Settings > Download a backup** to keep a copy.

The terminal version stores JSON files in `data/`, and makes an automatic daily backup in `data/backups/` (the last 10 are kept):

- `data/questions/<topic>.json`: the question bank
- `data/progress/<topic>.json`: answers, streaks, level and subtopic confidence
- `data/assignments/<module>/<id>.json`: one folder per module, each holding only that module's assignments (brief, rubric, key concepts, outline and drafts with feedback). For example `data/assignments/composition/film-cue.json`. Assignments with no module go in `data/assignments/general/`. You can move an assignment by moving its file to another module's folder.
- `data/modules.json`: modules you made in the browser app, after restoring a browser backup here

These files are git-ignored, so they stay on your Mac. `python main.py backup` saves everything to one file you can also restore in the online app.

## Troubleshooting

- **"Can't reach the model at http://localhost:8080"**: the local model isn't running. Start it with `bash scripts/start_llm.sh` and wait for `server is listening`.
- **"still loading the model"**: wait a minute. The first load from disk is slow.
- **The model took too long**: the default timeout is 300 seconds. Raise it with `export LE_LLM_TIMEOUT=600`, or switch to the 3B model or an online API.
- **`setup_llama.sh` fails to build**: the newest llama.cpp sometimes needs a newer compiler than macOS 11 has. Try an older release:
  `cd ~/llama.cpp && git fetch --depth 1 origin tag b4500 && git checkout b4500`, then run the script again.
- **The model download fails**: download the `.gguf` file in your browser from the Hugging Face page (search "bartowski Qwen2.5-7B-Instruct-GGUF") and put it in `learning-engine/models/`.
- **Port 5050 is busy**: run `python main.py web --port 5051`.

## For developers

```
main.py                 command line entry point
engine/config.py        settings, topics, AI providers, adaptive thresholds
engine/llm_client.py    OpenAI-compatible client, streaming, JSON extraction and retries
engine/prompts.py       every prompt and JSON schema
engine/question_bank.py storing, validating and picking questions
engine/progress.py      per-topic progress and confidence scores
engine/adaptive.py      the level up/down rules (pure logic)
engine/generator.py     making questions with the AI, one at a time
engine/quiz.py          quiz sessions (shared by terminal and browser)
engine/review.py        weak spot reports and study plans
engine/assignments.py   assignment storage
engine/tutor.py         learn and writing-coach features
engine/ui.py, cli.py    terminal interface
engine/models.py        fetching each provider's model list
engine/stats.py         streaks and reviews due
engine/backup.py        one-file backup and restore (same format as the browser app)
engine/web.py           serves app/ on localhost (Python's built-in web server)
app/                    the browser app: static files, no build step, hosted on GitHub Pages
  engine.js             all logic (AI client, questions, progress, spaced review, backups)
  ui.js, index.html     the page
  sw.js, manifest       installable app and offline support
.github/workflows/      tests, and publishing app/ to GitHub Pages
scripts/                llama.cpp setup and start scripts
tests/                  unit tests and a fake model server
```

Run the tests with `python -m unittest discover -s tests -t .` and `node --test tests/js/engine.test.mjs`.
To try the app without a model, run `python tests/fake_llm_server.py` in one window. It pretends to be llama-server on port 8080 and returns canned questions. Then run `python main.py web` and pick **Local model** in Settings.

Local models get extra protection against broken output. Questions are requested one at a time with a JSON schema, which llama-server enforces as a grammar. Replies are then parsed tolerantly (code fences, extra chatter and trailing commas are handled), validated, and retried up to twice with a correction prompt.
