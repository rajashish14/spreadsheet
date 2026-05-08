# Spreadsheet Engine

This project is a spreadsheet-style web app built with React and Vite. It supports live formula evaluation, dependency tracking, circular reference detection, undo/redo, resizing of rows and columns, and a dynamic grid that can grow to larger sizes.

I built it as an assignment submission with the goal of making the interface feel clean, practical, and close to a real spreadsheet workflow.

## Links

- Live Demo: `https://spreadsheet-xi.vercel.app/`
- Repository: `https://github.com/rajashish14/spreadsheet`

## What it does

- Edit cells directly in the grid
- Enter plain text, numbers, or formulas
- Recalculate dependent cells automatically
- Detect circular references and invalid formulas
- Resize columns and rows like a spreadsheet
- Double-click a column edge to auto-fit it to content
- Increase or reduce the grid size from the toolbar
- Use undo and redo while editing
- Keep sheet state in the browser after refresh

## Formula support

The app supports a useful set of spreadsheet functions, including:

- `SUM`, `AVERAGE`, `MIN`, `MAX`
- `COUNT`, `COUNTA`, `MEDIAN`, `STDEV`
- `ABS`, `INT`, `SQRT`, `ROUND`, `POWER`
- `MOD`, `ROUNDUP`, `ROUNDDOWN`, `LEN`
- `IF`, `AND`, `OR`, `NOT`, `XOR`

Examples:

- `=A1+B2`
- `=SUM(A1:A3)`
- `=IF(A1>0, 1, 0)`
- `=MEDIAN(A1:A3)`

## Tech stack

- React
- Vite
- `expr-eval` for formula parsing
- Node test runner for formula engine tests

## Project structure

- `src/App.jsx` - spreadsheet UI and interaction logic
- `src/App.css` - layout and visual design
- `src/spreadsheetEngine.js` - formula engine and recalculation logic
- `test/spreadsheetEngine.test.js` - engine tests

## How to run the project

Install dependencies first:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Run the tests:

```bash
npm test
```

Create a production build:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

## Notes

- The app runs fully on the client side, so no backend is needed.
- The formula engine is written to avoid `eval` and uses safer parsing instead.
- If the default port is busy, Vite will automatically use the next available one.
- Sheet data, grid size, and custom row or column sizes are saved in the browser.

## Submission summary

This assignment shows a working spreadsheet engine with a polished UI and practical spreadsheet behavior. It is built to demonstrate formula handling, reactive updates, and a clean user experience in a compact React app.