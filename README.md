# Classcollect

A free, open collection of class notes, summaries and study resources.

**Website:** https://ufwahmzd.github.io/Classcollect/

Browse notes by course, search every note at once, and read them on a phone or
computer.

## Layout

Each course gets its own folder inside `courses/`, named after the course:

```
Classcollect/
├── courses/
│   ├── course-1/
│   │   ├── notes/          lecture notes and summaries
│   │   ├── exercises/      practice problems with worked solutions
│   │   └── resources.md    links to useful readings, videos and tools
│   └── course-2/
├── site/                   the website (HTML, CSS, JavaScript)
└── scripts/build.py        turns the notes into the website
```

Notes are Markdown (`.md`) files. On the website:

- The course name comes from the folder name: `course-1` shows as **Course 1**.
- A note's title comes from its first `# Heading`.
- Number prefixes such as `01-` set the order and are hidden.

`courses/example-course/` shows how it works. Delete it once you have real notes.

## Adding notes

**On GitHub:** open the course folder, click **Add file → Create new file**
(or **Upload files**), and commit. The website updates by itself within a
couple of minutes.

**On your computer:**

```bash
git clone https://github.com/ufwahmzd/Classcollect.git
cd Classcollect
# add or edit .md files in courses/, then preview:
python3 scripts/build.py
python3 -m http.server -d _site
# open http://localhost:8000
```

Then commit and push to `main` to publish.

## Contributing

Corrections and additions are welcome:

1. Fork the repository.
2. Add or fix notes in the matching course folder.
3. Open a pull request with a short description of the change.

Please share only your own work or material you are allowed to share. Do not
upload copyrighted textbooks, slides or exam papers.

## License

Released under the [MIT License](LICENSE). You are free to use, copy, modify
and share this material, including commercially, as long as the copyright and
license notice are kept.
