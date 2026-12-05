# Rerank: dlaczego nie ma go w planie (2026-11-21)

Plan nie zawiera rerankingu, czyli ponownej oceny kandydatów przez model albo cross-encoder. Wcześniejsze sekcje nie uzasadniają tej decyzji. Poniższe powody to wnioski z przeglądu z 2026-11-21. Autor planu ich nie potwierdził.

Kolejność wyników w planie ustalają trzy kroki retrievalu (zadanie 3.1):
- **Multi-query:** model generuje do 2 dodatkowych wariantów zapytania.
- **RRF (`reciprocalRankFusion`, k = 60):** scala rankingi z poszczególnych zapytań. To fuzja kolejności, a nie ocena trafności.
- **Bramka jakości:** odrzuca fragmenty z `similarity < RETRIEVAL_MIN_SCORE` i zostawia `RETRIEVAL_TOP_K`.

Prawdopodobne powody braku rerankingu:
1. **Koszt.** Ten zestaw kroków jest tani i deterministyczny. Rerank przez LLM to dodatkowe wywołanie modelu przy każdym pytaniu, z dodatkowym opóźnieniem i kosztem.
2. **Słaby wzorzec do przeniesienia.** Jedyny rerank w przeglądanych repozytoriach (`langchainjs-app/src/retrieval/rerank-documents.ts`) nie ma ścieżki zapasowej. Gdy model zwróci pustą listę albo same nieznane identyfikatory, zostaje 0 dokumentów (`docs/PORÓWNANIE-TRZECH-REPO.md`, sekcja o `langchainjs-app`).
3. **Mała baza testowa.** Fixtures to kilka plików Markdown, więc rerank niewiele zmieniłby w wynikach evali.

Przegląd z 2026-11-21, z którego powstał etap 10, szukał błędów, luk bezpieczeństwa i braków produkcyjnych, a nie brakujących technik RAG. Dlatego rerank nie trafił też do etapu 10.
