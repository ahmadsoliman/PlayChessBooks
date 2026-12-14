# SPDX-License-Identifier: GPL-3.0-or-later
"""The AI coach (docs/ai-coach.md): explains positions in words, from facts the app computed.

The browser sends the positions, Stockfish's lines and the author's text; `facts` re-checks
them with python-chess, `prompts` turns them into a prompt, `service` asks Gemini, and
`validate` checks every move and claim in the answer before it goes back.
"""
