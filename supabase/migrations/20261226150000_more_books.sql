-- SPDX-License-Identifier: GPL-3.0-or-later
-- A library keeps as many books as its owner likes; only the saved PDF files are limited
-- (book_files_per_user, the app deletes the oldest file to make room). This stays only as a
-- guard against abuse, next to library_bytes_per_user.
--
-- Apply before or after the frontend: no code depends on it.
update private.limits set value = 10000 where name = 'books_per_user' and value < 10000;
