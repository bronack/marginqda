# marginQDA

Open source qualitative data analysis that runs in your browser. Your research stays on your computer. It goes to an AI company only if you choose one, with your own key.

Use it at [marginqda.com](https://marginqda.com). It is free.

## The screens

The start screen has a new project, a project file, the practice project and your projects. Inside a project, the blue panel on the left leads to **Files**, **Codes**, **Project memo**, **Search**, **Ask your data**, **Find themes**, **AI log**, **AI settings** and **Save and export**. The menus on top have the same places as tools. In a narrow window, both are behind **Menu**. Codes can be opened without a transcript. Under a transcript, **Code to** gives the picked words a code by name.

`shell.js` runs this frame. The screens themselves are in `app.js`, `reader.js` and the `-ui.js` files.

## Open it

Safer for interview data: serve the folder and use a web address.

    python3 -m http.server 8000 --bind 127.0.0.1
    # then visit http://localhost:8000

This keeps the server on your computer only. Use that port for marginQDA only: browser storage belongs to the address and port, so anything else served there could read your projects.

Or double-click `index.html`. It opens in your browser with no install and no internet. Browsers share storage between all pages opened as files, so another page opened the same way could read your projects. The app says so on screen.

## Transcribing a recording

Open a recording, choose **Transcribe on this computer**, pick a speech model (one is recommended), choose the language, and start. Try it with a short recording and the Tiny model first.

The words are written out on your computer, by the graphics chip if it can, or more slowly without it. The recording never leaves the computer. marginQDA does not mark who is speaking, and automatic transcripts have mistakes, so check the words.

In the transcript, choose the time beside a line to hear it. **Click a word to hear it** is off until you select it. To correct a line, click in it and choose **Edit this line**, or press E on its time. Codes and memos stay on their words. If none of the coded words would stay as they were, marginQDA shows what the code will cover and asks before saving; it refuses a correction that would leave a code nothing to cover. **Undo** is available until you leave the transcript.

To delete a downloaded model, go to **Speech models** on the home screen. Each downloaded file is checked against its known fingerprint when it is downloaded. It is not checked again each time it is used (for Small that would add about 3 seconds to every start).

## Searching the transcripts

Under **Explore**, choose **Search**. Type a word or a phrase. marginQDA looks in all the transcripts of the project, with or without capital letters, and finds parts of words too. Choose a match to open the transcript there, and **Back to your search** to return.

## Fixing a word everywhere

A name is often spelled wrong in many places, and in more than one way. In a project, choose **Fix a word everywhere**. Type each wrong spelling on its own line, type the correct one, and choose **Show the matches**.

- marginQDA finds whole words, with or without capital letters, in the transcripts you choose. You see each match with the words around it, one spelling after the other, and you can untick any of them. A place that already reads right is left out. Nothing changes until you choose **Change**.
- Codes, memos and the times of the words stay on the same words. If a code covered part of a word, it covers the whole new word.
- **Undo** puts every match back, until you close or reload the page. After several changes, you can undo up to 10 of them, the newest first. Codes and memos you added in between are kept. It is not possible once the words of one of these transcripts were changed again.
- File names, code names and memos do not change, and the AI log keeps the words as they were sent. An answer or a theme from the AI that came from a changed passage is no longer shown.

## AI (off until you choose one)

Go to **AI settings** on the home screen or in a project. marginQDA can check the computer and recommends one of two choices:

- **Ollama.** A free program that runs AI on this computer. The screen has the steps to install it and to let marginQDA use it.
- **Your own key** for Claude, ChatGPT or Gemini. Words leave the computer, so each project asks for permission first and reminds you about consent and IRB approval. The key is forgotten when the page closes, unless you ask marginQDA to remember it.

Every request is written in the project's **AI log** before it is sent: what was sent, where, to which model, and what came back. AI does not work when marginQDA is opened as a file (`file://`). The log repeats the words that were sent, and it is part of the saved project file. Think of it when you share that file.

A small **built-in AI** that runs in the browser is not offered now. In a test on a real interview, only 2 of its 6 suggested codes were useful. It can come back for a lighter job, if a real test shows that it does that job well.

### AI suggests codes

This needs Ollama or your own key.

Open a transcript. Under **AI suggestions**, choose **Suggest codes for this passage** or **Suggest codes for the whole transcript**. marginQDA shows one suggestion at a time: a code, the words it is about, and why. **Accept**, **Change** or **Reject** each one. Nothing is coded until you accept it, and Undo takes a decision back.

- marginQDA looks up every quote in your transcript and shows your transcript's own words. A suggestion whose quote is not there is left out, and marginQDA says how many were.
- A long transcript is sent in parts. The AI sees one part at a time, with your codebook. It does not see your coded passages or memos.
- Suggestions that you have not decided about stay with the transcript.
- The AI log keeps every request and every decision, also the ones you took back.

### Ask your data

This needs Ollama or your own key too. Choose **Ask your data a question** in a project, type a question, and choose which transcripts the AI should read.

- The AI reads each transcript part by part and quotes the passages it finds. marginQDA looks up every quote in the transcript and shows the transcript's own words. A quote that is not there is left out.
- Then the AI writes a short answer from those passages only. marginQDA leaves out every sentence that does not point to a passage. If no passage is found, no answer is written.
- Each number in the answer leads to its passage, and each passage leads to its place in the transcript. It is picked there, so you can code it or write a memo.
- The AI can miss passages, and it can misread one. A sentence that points to a passage can still be wrong, so read the passages.
- You can remove a question from the list of questions you asked, and put it back. The AI log keeps it in both cases.
- Questions stay in the project's AI log and can be opened again. Leaving the screen stops the AI, and what it found is kept.
- If you remove a transcript and clear its words from the log, an answer that was made from it is cleared as a whole.

### Find themes

This needs Ollama or your own key too, and at least two codes with coded passages. Choose **Find themes in your codes** in a project, then **Suggest themes**.

- The AI gets the names and descriptions of your codes, and passages you coded with each, from all your transcripts. It does not get whole transcripts, memos, or coded stretches of recordings. In a large project it gets a selection, and marginQDA says how many passages, and which codes do not fit.
- marginQDA shows a theme only when it names at least two of your codes and points to a passage of one of them. You can open each passage in its transcript.
- Keep a theme, change it, or leave it out. A theme you keep becomes a code with a description, and the codes you selected move under it. Your coded passages do not change. A code that already sits under another one is not selected, so it stays there unless you say so.
- You can undo a theme you kept at any time, also after asking again. The codes go back to where they were. The code of the theme is deleted only if you did not change or use it. If you cleared the words of a removed transcript that the theme was made from, Undo is no longer there.
- In the Codebook, a code with codes under it also shows their passages.
- The AI can group codes that do not belong together, so read the passages first. The AI log keeps every request and every decision.

### If a participant withdraws

Remove the transcript, and check **Also clear its words from the AI log**. You can also do it later in the project's AI log. The words sent, the AI's answers, the quotes, the codes and the transcript's name become `[removed]`. If a code description quotes the transcript, it is cleared from the log too, wherever it was sent. A quote is four words in a row, so an ordinary phrase can count, and a shorter quote is not found. It works best when you clear while you remove: later, marginQDA only knows the words that were sent to the AI. When it was, which AI, and what you decided stay, so your record of the methods is still true. This cannot be undone.

marginQDA does not change these: project files and exports you saved before, another copy of the project in this browser, words you typed yourself into a code name, a code description or a memo, the original file, and anything already sent to an AI company. Change your code descriptions and memos first, if they quote the person.

## What goes over the network, and when

- Nothing at all until you choose a button that says so: **Download ... and transcribe**, or one of the AI buttons below.
- Then the browser asks `huggingface.co`, and the file servers it sends you to (`*.hf.co`), for the files of that one model. Like any download, they see your internet address. They get no project name, file name, recording or text, no cookies and no referring page.
- The page itself cannot reach the internet. A small sandboxed frame (`get-model.html`) does the download and cannot see anything marginQDA keeps. Every file is checked against a known size and SHA-256 before it is used.
- After the download, transcribing works with no internet.
- **Watch the tutorial** plays a video from YouTube (`youtube-nocookie.com`). YouTube sees your internet address and the address of the website, and nothing from marginQDA. Only `video.html` can access YouTube. The page itself cannot.
- **Check this computer** and **Test connection** for Ollama talk only to Ollama on this computer (`localhost:11434`).
- **Set up the built-in AI**, for someone who chose it before, downloads one model from huggingface.co (about 1 GB), unless the browser has its own AI.
- With your own key, the test asks the company for its list of models. After that, words go to that company only from projects where you allowed it.

Sizes are from about 45 MB (Tiny, without a graphics chip) to about 1.6 GB (Turbo). The models are kept in their own browser database, apart from your projects, and are not part of a saved project file.

## What it does so far

- Make projects and rename them.
- Delete a project and all its work after a clear confirmation. This cannot be undone. Original files and saved project files stay on the computer.
- Write out the words of a recording on your own computer, and keep the transcript linked to it (see above).
- Remove all marginQDA data from the browser at the end of a study, with a clear confirmation. This deletes the speech models and the AI model, any kept AI key and the AI settings, every project and all transcripts, recordings, codes, coded passages and stretches, memos and AI logs, and removes marginQDA's text-size choice. It does not delete original files or saved project files. It is not secure erasure: traces may stay on the disk or in backups. Each browser, and each address marginQDA is opened from, keeps its own data, so repeat it in each.
- Save one project as a versioned JSON file, then open it again after clearing the browser or in another browser. The file holds the project memo, transcripts, original audio and video recordings, codes, coded passages and stretches of time, and memos. Opening never replaces existing work. Project files over 200 MB are refused; the browser copy stays intact.
- Download a Markdown report with full transcripts, a JSON data file, and CSV tables of codes, passages and memos. Recordings and the AI log are left out of these. Coded times and recording memos are included.
- Download a Word report that ends with an AI methods appendix, or the appendix alone. They have the AI log in them: what was sent, where, what came back, and every decision. marginQDA warns you first when the log still has words of a transcript you removed.
- Export one self-contained, read-only web page. It opens offline with no install and lets anyone explore the project memo, transcripts, codebook, coded passages and stretches, and memos. Audio and video bytes are not included; recording names, coded times and memos are included. The page makes no network requests.
- Open a project and add plain text (.txt), Word (.docx), or PDF transcripts. Files are read on this computer and are never sent anywhere.
- Add MP3, WAV, M4A, AAC, FLAC, OGG, WebM, MP4, M4V, MOV or OGV recordings. The browser checks that it can play the file and stores the original bytes in IndexedDB.
- Play audio or video with the browser's native controls. Type start and end times, or use the current playback time, to code a stretch with the same codebook, memos, code counts and Undo as transcript passages. Each coded stretch has buttons to play it and review its codes and memo, and survives reload.
- Read a transcript in large type. Text size buttons change it, and the choice is remembered.
- Remove a transcript or recording (with a confirmation, and an Undo right after). Its coded passages or coded stretches go with it, and Undo brings them back.
- Make codes in a codebook. Each code shows how many passages or stretches carry it, across the whole project.
- Click a code to see every passage or stretch carrying it across the project, with a button that jumps back to its transcript or recording.
- Code a passage with one or more codes. Pick the passage by dragging with the mouse or a finger, or by keyboard.
- Coded passages are marked in the text (shading and underline). Click one, or Tab to it and press Enter, to see its codes and remove one. Undo stays until you change something else.

### Picking a passage without a mouse

Click the transcript (or Tab to it), then:

- Up and Down (or K and J): move to the previous or next sentence.
- Shift with Up or Down: add or take away a sentence.
- Alt and Shift with Left or Right (Option and Shift on a Mac): move the end of the passage one word.
- Enter: open the coding panel. Escape: clear the passage.

Each move is read out by a screen reader. The same moves are real buttons under "All keys, and buttons for picking", for screen readers that keep the arrow keys for themselves.

Word headings, paragraphs, tables, and Shift+Enter line breaks become plain text. PDF text is simplified into lines and paragraphs. Images are not imported. Older Word .doc files must be saved as .docx first. A scanned PDF needs OCR (optical character recognition) before its words can be imported; pages without readable text are explained after import.

## Download a report or data files

Inside a project, use **Download report (Markdown)** for a readable report you can paste into an AI. It contains the project memo, codebook, exact coded passages, all passage memos, recording time ranges, and every full transcript. The other buttons download the codes, passages and memos as one JSON file or as separate CSV tables, without the full transcripts.

Only saved memos are exported. Original recordings and original Word or PDF files are not included. The AI log is only in the two Word files. These files are not backups: marginQDA cannot open them again. The files are not encrypted, and their names use the project name. Pasting a report into an AI is a separate choice made outside marginQDA. See [OPEN-DATA.md](OPEN-DATA.md) for every field, the CSV layout, and spreadsheet formula protection.

## Where your projects live

In your browser's private storage on this computer (IndexedDB, database version 5: projects, files, codes, codings, passageMemos). Use the same browser and the same way of opening the app (file or web address) to see them again. A private or incognito window may not keep them. Clearing browser data erases them.

Use **Save project as a file** inside a project to download one `.margin.json` file. If the project has recordings, **Save without the recordings** makes a small file with everything else: transcripts, codes, coded times, memos and the AI log. Use it when the recordings add up to more than about 150 MB. The file and the page say which recordings are missing. Keep them yourself: after you open the project, open a recording and add its file, and it plays again with its codes. marginQDA takes only the same recording, because coded times would be wrong on another one. Use **Open a project file** on Home to review and open it. The file is not encrypted, so keep it as private as the original transcripts and recordings. [The open JSON format is documented in PROJECT-FILE.md.](PROJECT-FILE.md)

## Tests

    npm run test:unit    # storage, import, transcript and coding logic, no installs
    npm install          # once, for the browser test (adds Playwright as a dev tool)
    npm run test:e2e     # real browser run on file:// and http://localhost (add "file" or "http" to run one)
    npm run test:real -- file gpu tiny ../../test-data/sample-interview-audio.m4a
                         # a real speech model on a real recording; needs the internet for the download

If Playwright is installed somewhere else, point `NODE_PATH` at its `node_modules`. If it has no bundled browser, set `CHROME` to the path of a Chrome.
Do not run `node --test test/`: it also picks up `e2e.js`, which is not a unit test.

## Local libraries

Mammoth 1.13.1 reads Word files, and PDF.js 6.5.438 reads PDFs. Both are included under `vendor/`; there are no runtime package installs or CDN requests. See `vendor/README.md` for the exact source files and checksums. Their licenses and all bundled third-party notices are included beside them.

## License

Copyright (C) 2026 Steve Bronack

marginQDA is free software. You can use it, share it and change it under the GNU Affero General Public License, version 3 only (AGPL-3.0-only). If you share a changed version, or let people use one over a network, you have to give them its source code under the same license. It comes without any warranty. See [LICENSE.txt](LICENSE.txt).

- **What you export is yours.** An exported web page holds some of marginQDA's code, and you can still share it under any terms. See [LICENSE-EXCEPTION.txt](LICENSE-EXCEPTION.txt).
- **The name is not part of the license.** Give a changed version its own name. See [TRADEMARK.md](TRADEMARK.md).
- **The libraries in `vendor/` keep their own licenses.** See [vendor/README.md](vendor/README.md).
- **Want to help?** See [CONTRIBUTING.md](CONTRIBUTING.md).
