# PlayChessBooks

Turn a photo of a chess book page into an interactive lesson: the diagram becomes a live board, the author's moves and variations become a navigable tree, and the author's notes appear at the right moment. Then play the position against Stockfish.

Status: early development. See the [PRD](docs/PRD.md) and the [implementation tasks](tasks/README.md).

## Run it locally

```sh
docker compose up --build
# frontend: http://localhost:5173  API: http://localhost:8000/api/v1/health
```

Or without Docker:

```sh
cd backend && uv sync && uv run uvicorn app.main:app --reload
cd frontend && npm install && npm run dev
```

`make check` runs every linter and test. `make schema` regenerates the JSON Schema, TypeScript types and fixtures after a change to `backend/app/models/lesson.py`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Contributors sign a [CLA](CLA.md) on their first pull request.

## License

PlayChessBooks is licensed under the [GNU General Public License v3.0 or later](LICENSE).

Third-party components:
- [chessground](https://github.com/lichess-org/chessground) (GPL-3.0) for the board.
- [python-chess](https://github.com/niklasf/python-chess) (GPL-3.0) for chess rules on the server.
- [Stockfish](https://stockfishchess.org/) via [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0), added in milestone M2.
- [ChessQueries](https://github.com/JSeytre/chessqueries) board recognition models, PolyForm Noncommercial 1.0.0. These are an **optional download**, not part of this repository, and must not be used for commercial purposes.
