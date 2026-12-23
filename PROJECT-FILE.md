# marginQDA project file, versions 1, 2 and 3

A marginQDA project file is UTF-8 JSON. Its usual file name ends in `.margin.json`, and its MIME type is `application/json`. It is plain, unencrypted research data: anyone who has the file can read it.

The file is a snapshot of one project's saved work. It contains the project, its extracted transcript text, original audio and video bytes, codes, coded passages and time ranges (called `codings`), and memos. Text still sitting unsaved in a memo box is not included and remains in the app. The file does not contain the original Word or PDF binary files; marginQDA stores and exports the text extracted from them.

## Top-level fields

| Field | Type | Meaning |
|---|---|---|
| `format` | string | Always `margin-qda-project`. |
| `version` | number | `3` when a transcript with word times (`timing`) is present; otherwise `1` for a text-only project and `2` when recordings are present. |
| `exportedAt` | string | ISO 8601 export time. Informational; not restored. |
| `project` | object | One project record. |
| `files` | array | Transcript and recording records. |
| `codes` | array | Codebook records. |
| `codings` | array | Code assignments to transcript spans or recording time ranges. One assignment per code and span. |
| `passageMemos` | array | One memo per transcript passage or recording stretch, whether or not it has codes. |

Arrays may be empty. Array order has no meaning. Readers should ignore fields they do not understand; this version of marginQDA restores the documented record fields below.

## Record fields

### `project`

- `id`, `name`, `created`, `modified`: strings. Times are ISO 8601.
- `memo` (optional): the whole-project memo string.

### `files`

- `id`, `projectId`, `name`, `text`, `added`: strings. `added` is ISO 8601.
- `words`, `bytes`: non-negative integers from import. They are informational and are not recalculated during a project-file import.
- `text` is the cleaned, extracted transcript shown in marginQDA. Its line breaks and Unicode characters are preserved.

Version 2 recording files have these fields instead of `text` and `words`:

- `kind`: `audio` or `video`.
- `mime`: the recording's MIME type, such as `audio/wav` or `video/webm`. Only the types listed in `media.js` (`ALLOWED`) are opened. Playlists are refused, whatever their type says.
- `duration`: positive length in seconds, at most 360000 (100 hours).
- `missing`: `true` when the project was saved without this recording (version 10). There is no `data` then. All other fields, and the codes and memos on the recording, are as usual. `print` (16 hexadecimal digits) says which recording belongs here: it is made from the size and from pieces of the file (`fingerprint` in `media.js`), and nothing can be heard from it.
- `data`: the original file bytes as standard base64. `bytes` is the decoded byte count. The base64 representation is about one third larger than the original recording, so a 200 MB project file holds about 150 MB of recordings.

### Transcripts made from recordings (version 3)

A transcript that marginQDA wrote from a recording is a text record (`text`, `words`, and so on) with one more field, `timing`. Its `text` has one line per paragraph, with a blank line between lines.

`timing` has exactly these four fields:

- `recordingId`: the `id` of an audio or video record in this file, or `null` if the recording is not in the file (for example, it was deleted before saving).
- `model`: which speech model wrote it, such as `small`. A string of 1 to 40 characters.
- `language`: the language it was asked to write, such as `en`. A string of 1 to 40 characters.
- `marks`: a flat array of whole numbers, four for each word in order: `charStart`, `charEnd`, `startMs`, `endMs`. The offsets are UTF-16 offsets into `text`, with `charStart < charEnd <= text.length`, and words do not overlap. The times are milliseconds from the start of the recording and never go backwards.

Versions 1 and 2 have no `timing`; a `timing` field in them is ignored. An older marginQDA refuses a version 3 file and asks for a newer version.

### `codes`

- `id`, `projectId`, `name`, `created`: strings. `created` is ISO 8601.
- `description`, `example`, `memo` (optional): strings.
- `parentId` (optional): the ID of another code in this file, or `null`. Parent relationships cannot contain a loop.

### `codings`

- `id`, `projectId`, `fileId`, `codeId`, `text`, `created`: strings. `created` is ISO 8601.
- `start`, `end`: non-negative numbers, with `start < end`. Transcript offsets are integers; recording times may have up to three decimal places.
- `fileId` and `codeId` reference records in this file.
- Offsets count UTF-16 code units in the referenced transcript's `text`, matching JavaScript's `slice`. For example, an emoji counts as two units.
- `text` must equal `files[i].text.slice(start, end)` for the referenced transcript.
- For a recording, `start` and `end` are seconds rounded to milliseconds, within `duration`. `text` is the display label made from those times, such as `0:10 to 0:40`.

### `passageMemos`

- `id`, `projectId`, `fileId`, `text`, `memo`, `created`, `modified`: strings. Times are ISO 8601.
- `start`, `end`: the same UTF-16 offsets or recording seconds as for `codings`.
- `text` must equal the referenced transcript slice or recording time label.
- `id` is `pm:` + `fileId` + `:` + `start` + `:` + `end`. For a recording the times may have a decimal point, as in `pm:f1:10.2:40`.

Every record's `projectId` must equal `project.id`. IDs are ASCII letters, numbers, colons, underscores, or hyphens, and are unique within their record type. marginQDA validates all references, offsets, quoted text, duplicate records, and code relationships before opening a file. IDs that are names built into JavaScript objects (such as `constructor` or `__proto__`) are refused. Opening a file always makes a new project: every record gets a new ID, with all links kept, so a file never merges into or overwrites existing work, and the same file can be opened twice. If a project with the same name already exists, the new one is named `Name (2)`, `Name (3)` and so on. Files over 200 MB are refused before they are read. A file with a higher `version` than this app knows is refused with a message to use a newer marginQDA.

## Example

```json
{
  "format": "margin-qda-project",
  "version": 1,
  "exportedAt": "2026-12-21T12:00:00.000Z",
  "project": {
    "id": "p1",
    "name": "Example study",
    "created": "2026-12-01T09:00:00.000Z",
    "modified": "2026-12-01T10:00:00.000Z",
    "memo": "A project memo."
  },
  "files": [
    {
      "id": "f1",
      "projectId": "p1",
      "name": "interview.txt",
      "text": "It was loud.",
      "words": 3,
      "bytes": 12,
      "added": "2026-12-01T09:30:00.000Z"
    }
  ],
  "codes": [
    {
      "id": "k1",
      "projectId": "p1",
      "name": "Noise",
      "created": "2026-12-01T09:40:00.000Z",
      "description": "Talk about noise."
    }
  ],
  "codings": [
    {
      "id": "c1",
      "projectId": "p1",
      "fileId": "f1",
      "codeId": "k1",
      "start": 0,
      "end": 12,
      "text": "It was loud.",
      "created": "2026-12-01T09:50:00.000Z"
    }
  ],
  "passageMemos": [
    {
      "id": "pm:f1:0:12",
      "projectId": "p1",
      "fileId": "f1",
      "start": 0,
      "end": 12,
      "text": "It was loud.",
      "memo": "A passage memo.",
      "created": "2026-12-01T09:55:00.000Z",
      "modified": "2026-12-01T09:55:00.000Z"
    }
  ]
}
```

Version 2 adds recording records and time ranges without changing the meaning of version 1 transcript fields. Version 3 adds `timing` on transcripts that were made from a recording. Version 4 adds `aiLog`, and is used only when the project has asked an AI something. Version 5 adds where the words of a request came from, and what the person decided about each suggested code. It is used only when the log has such records. Version 6 marks what was cleared from the log after a transcript was removed, and is used only when something was. Version 7 adds questions about the transcripts, and is used only when one was asked. Version 8 adds themes, and is used only when themes were asked for. Version 9 marks the questions that were taken out of the list of questions, and is used only when there is one. Version 10 marks recordings that were left out of the file, and is used only when there is one. A later incompatible format will use a new `version` number.

### `aiLog` (version 4)

A list with one record for each request sent to an AI:

- `id`, `projectId`: text.
- `created`: when the request was made. `finished`: when it ended, or `null` if no end was recorded.
- `status`: `done`, `failed`, `stopped`, or `sent` (no answer was recorded).
- `purpose`: what the request was for, in plain words.
- `place`: `computer` or `cloud`. `provider`, `model` and `sentTo`: which AI, which model, and where the words went.
- `system`, `prompt`: the exact instructions and words sent. `response`: the exact answer. `error`: what went wrong, or empty.

Version 5 adds these fields to a request about a transcript:

- `fileId`, `file`: the transcript and its name then. `scope`: `file` or `passage`. `start`, `end`: which part of the text was sent.

Version 5 also adds a record for each decision about a suggested code. It has the fields above, with an empty `prompt` and `response`, and:

- `about`: the `id` of the request. `suggested`, `quote`, `why`: the code, the quoted words and the reason that the AI gave.
- `decision`: `accepted`, `changed`, `rejected`, or `undone` (the decision before it was taken back). Records are never removed, so the last one about a suggestion counts. `order` sorts those made at the same moment.
- `code`, `passage`: the code and the words that were tagged, or empty.

Version 6: when the person clears the words of a removed transcript, its name, the words sent, the answer, the error, the quotes, the reasons and the codes become `[removed]` in every record about it. Each of these records gets `cleared`, the time of the clearing. In a `prompt` about another transcript, a code description that quotes it becomes `[removed]`; that record gets no `cleared`. A quote is four words in a row, or six signs in writing without spaces. One more record says that it happened: `event` is `cleared`, and `entries` is how many records were changed. Its `provider`, `model` and `sentTo` are empty.

Version 7 adds these fields to a request that read part of a transcript for a question:

- `ask`: an id shared by all requests of one question. `part`, `parts`: which part this was, and how many there were in all. The question itself is in `prompt`, before and after the words.

Version 7 also adds a record for the request that wrote the answer. It has no `fileId`. It has `ask`, and:

- `cites`: the passages that were found, in the order of their numbers. Each has `fileId`, `file`, `start`, `end`, `text` and `why` (what the AI said about it). `used`: how many of them, from the first on, were sent to write the answer (60 at most). `cites` is empty only when the entry was `cleared`.
- `response` is the answer as the AI wrote it. marginQDA shows a line of it only when every sentence in that line points to one of the `used` passages, and quotes only words that are in the passages it points to.

When the words of a removed transcript are cleared, an answer that was made from it is cleared as a whole: its `cites` become an empty list and `used` becomes 0. A question that quotes the transcript becomes `[removed]` too.

Version 8 adds two kinds of record about themes. Both have `themes`: `true`, and no `fileId`.

- The request: `codes` lists the codes that were sent. Each has `id`, `name` and `n`, how many of the passages belong to it. `cites` lists the passages in the order of their numbers, code by code, in the form of version 7. It is empty only when the record was `cleared`. `response` is the answer as the AI wrote it. marginQDA shows a theme only when it names at least two of these codes and points to a passage of one of them.
- The decision about one theme: `about` is the `id` of the request, which must be in the file. `decision` and `order` are as in version 5. `suggested` is the theme's name and `why` what the AI said about it. `code` is the name that was used, `passage` the description, and `codes` the codes that were put under it (`n` is 0). `quote` is empty. When a theme was kept, `theme` is the `id` of the code it became, `made` says if that code was new, `filled` if it got its description then, and each of the `codes` has `from`: the `id` of the code it was under before, or `null`.

When the words of a removed transcript are cleared, a request for themes with a passage from it is cleared as a whole, and so are the decisions about its themes. A theme that was kept is a code like any other: it stays, with its name and description.

Version 9 adds `unlisted`: `true` to the requests of a question (those with `ask`) when the person took that question out of the list of questions. Everything else in them stays. If one request of a question has it, the question is not listed.

Version 11 adds two entries to `aiLog`: `event` is `shared` when the person sent the numbers of the log to the study of AI use, and `unshared` when they asked for them to be deleted. `entries` is the number of entries the numbers came from, and `prompt` is the exact text that was sent, with `left out` in the place of the share code. A reader refuses any other text there (`isBody` in `share.js`). The share code itself is never in a project file.

A project file never holds an AI key, and never holds the permission to send words to an AI company. Whoever opens the file is asked again.
