# Math Visuals: notes for Claude

Interactive visuals that help students see what a math idea means. It is plain HTML, CSS and JavaScript, with no build step, no framework, no packages and no external requests.

- Live site: https://richkejie.github.io/math-visuals/ (GitHub Pages, served from `main` of the public repository `richkejie/math-visuals`).
- Every push to `main` goes live, so `main` must always work.

## Layout

```
index.html              home page: tool cards grouped by category
README.md               link to the site, plus one line per tool, grouped the same way
shared/style.css        colour tokens, page width, headings, base button styles
tools/<name>/           one folder per tool (kebab-case name)
  index.html
  style.css             this tool's own styles
  script.js             this tool's logic (split into more files if big, e.g. limits/math.js)
.claude/launch.json     local server config "math-visuals" (python http.server, port 8123)
```

Every tool is self-contained. Common pieces (back link, `.seg` switches, `.go` / `.ghost` buttons, `.hint`, `.error`) are copied into each tool's `style.css` rather than shared. Copy them from a recent tool (bearings, vector-addition) so they look the same.

## Visual style

- **Calm and clean.** Warm off-white page (`--bg`), white cards (`--surface`), thin borders (`--border`), rounded corners (`--radius`, 14px; 10px for controls), one blue accent (`--accent`). No shadows, gradients or decoration.
- **Always use the tokens** in `shared/style.css`, never fixed colours for page chrome. A tool may add its own colours for the drawing (for example `--dir`, `--other` in bearings), and must give them dark-mode values in a `prefers-color-scheme: dark` block.
- **Dark mode and phones both have to work.** Test at 375px wide: no sideways scrolling (`document.documentElement.scrollWidth` should equal the window width), and controls must still fit.
- **Fonts:** `system-ui` for text, a monospace stack (`ui-monospace, "SF Mono", Menlo, monospace`) for numbers people type and for results, and a serif italic (Times-style) for algebra and vector letters. Use MathML (see `tools/limits/notation.js`) when real notation is needed.
- **Real symbols, not ASCII:** minus `−` (not a hyphen) for negative numbers, `×`, `÷`, `°`, `²`, `→`.
- **Page shape:** `← All tools` back link, `h1` title, then controls in one row (inputs, a blue `→` play button, a `Reset` ghost button), then the drawing next to a side panel with a caption, a result line and a muted hint. The layout becomes one column under about 760px.
- **Drawings are SVG** with a fixed `viewBox`, drawn from state by a pure `draw()` function. Colours in a drawing are consistent within a tool: each idea keeps its colour (for example the main thing in accent or pink, the "other form" dashed teal). The axis, grid and labels are muted grey.
- **Motion explains the idea.** Animations use `requestAnimationFrame` with easing, play one step at a time, pause between steps, and the caption says in plain words what is happening right now. Step chips or a `→` button let students replay a step.
- **Direct manipulation:** where it makes sense, let students drag things (round handles, using pointer capture) and also move them with the arrow keys. Dragging must not move or zoom the view; zoom only when an animation plays.

## Writing on the page

- The audience is school students. Use short, plain sentences and the words a textbook would use (for example the "F rule" and "Z rule" for corresponding and alternate angles).
- Be mathematically exact. If the user's own description of an idea is a simplification that is wrong in some cases, build it correctly and tell them (for example compass bearings are not always clockwise).
- Empty inputs fall back to sensible defaults (for example in vertex form, a = 1, h = 0, k = 0, and "-" alone means −1). Bad input shows a short `.error` message in `--warn` saying what's allowed; it never throws.
- Home page card: a short monospace `.preview` (an example, like `060° = N60°E`), an `h3` title, and one sentence. The README line uses the same sentence.

## Making a new tool

1. Ask which home page category it goes in if the user didn't say (current ones: Arithmetic, Basic Geometry, Quadratics, Calculus, Vectors). If there's no answer, pick one and say so.
2. `git checkout -b <tool-name>` from an up-to-date `main`.
3. Create `tools/<name>/index.html`, `style.css` and `script.js`, starting from a recent tool's structure. Link `../../shared/style.css` before the tool's own `style.css`, and load `script.js` at the end of `body`.
4. Add a card to that category's `<section class="category">` in the root `index.html` (a new category is a new `section` with an `h2` id), and a line under the same heading in `README.md`.
5. Test in the browser (see below) at desktop width, at 375px, and in dark mode, with no console errors. Check edge cases of the maths, not only the happy path (for example convert both ways for every value in a range).

## Workflow the user wants

- **One branch per tool or feature,** cut from `main`. Don't commit new work straight to `main`.
- **Commit, merge and push only when asked.** Typical requests: "Commit the working tree changes with a sensible message", or "commit, merge to main, delete branch, push to live". Commit messages are short imperative subjects ("Add bearings tool", "Default empty inputs in vertex form tool"), with a short body if useful.
- **Merging:** `git checkout main && git merge --ff-only <branch> && git branch -d <branch>`.
- **Pushing:** `git -c credential.helper= -c credential.helper='!gh auth git-credential' push origin main`.
- **After a push, check it's live:** wait until `gh api repos/richkejie/math-visuals/pages/builds/latest` shows status `built` for the new commit, then download the changed files from the site (add `?v=<sha>` to skip caches) and `cmp` them with the local ones.
- **Privacy:** the repository is public. Commits use the GitHub no-reply address set in this repository's git config (`user.email`). Don't change it, and never put the user's personal email in commits, files or pages.
- **Feedback comes in small steps** ("put the triangle law first", "default to 1"). Make just that change, test it, and report what changed and what you checked. If a request has two readings, pick the more likely one and say so, or ask when it really matters.

## Testing locally

- Start the server with the browser preview tool: `preview_start` with name `math-visuals` (http://localhost:8123). Don't start it from Bash.
- Pages are cached. After editing, reload with fresh files, for example in the page: `await fetch('script.js', {cache: 'reload'}); location.reload()`.
- Drive the tool with `javascript_tool` (set input values, dispatch `input` events, click buttons, call `play()`), and collect errors with `window.errs = []; addEventListener('error', e => errs.push(e.message))`. Take screenshots to check the look, and reset the viewport to desktop when done.
