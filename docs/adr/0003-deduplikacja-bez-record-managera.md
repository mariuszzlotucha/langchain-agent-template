# ADR 0003: Deduplikacja bez record managera

Data: 2026-12-05

Status: przyjęta

## Kontekst

Ingestion bazy wiedzy (zadanie 3.2 w `docs/plan-implementacji/etap-03-retrieval-ingestion.md`) uruchamiamy wiele razy na tym samym katalogu Markdown. Drugi przebieg nie może płacić drugi raz za embeddingi ani dublować fragmentów. Zmieniony plik ma zastąpić swoje stare fragmenty, a skasowany plik ma zniknąć z wyników wyszukiwania (audyt, punkty 7.2 i 7.3 w `docs/oceny/plan-alternatywny-audyt-checklista-2026-12-04.md`).

LangChain ma do tego `index()` z `@langchain/core/indexing` z trybami `cleanup: "incremental"` i `"full"`. Wymaga on dwóch rzeczy, których projekt nie ma:

- implementacji `RecordManagerInterface` z trwałym zapisem. Gotowe implementacje (np. Postgres) są w `@langchain/community`, a to ciężki pakiet z setkami integracji i własnymi zależnościami, z którego potrzebowalibyśmy jednej klasy;
- `VectorStore` z `@langchain/core/vectorstores`. Projekt ma własny port `VectorIndex` (`src/ports/vector-index.ts`), bo potrzebuje filtra tenanta, wersji indeksu i wymiaru wektora, których klasa abstrakcyjna nie zna.

Pierwotny plan powoływał się też na ustalenie 14: `@langchain/classic` wymagał `@langchain/core ^1.5.0`, a core był przypięty na 1.4.1. Od 2026-12-03 core to 1.5.2, więc ten powód już nie obowiązuje (`docs/plan-implementacji/ustalenia.md`, ustalenie 14). Zostaje powód z `@langchain/community` i własnego portu.

## Decyzja

Deduplikację robimy sami, w `src/ingestion/ingest.ts`, na porcie `VectorIndex`:

- Fragment identyfikuje hash treści: `contentHash` = sha256 tekstu fragmentu, `chunkId` = `${sourceId}#${contentHash.slice(0, 12)}`.
- Klucz fragmentu to `(tenant_id, index_version, source_id, content_hash)`. Wersja indeksu jest stanem adaptera (jedna instancja `VectorIndex` obsługuje jedną wersję), więc w porcie klucz ma postać `(tenantId, sourceId, contentHash)`.
- Dla każdego źródła: podział, `existingHashes`, osadzenie tylko nowych fragmentów, `upsert` (pomija istniejący klucz), `deleteStale` ze wszystkimi bieżącymi hashami źródła.
- Na końcu `deleteMissingSources(tenantId, sourceIds)` usuwa źródła tenanta, których nie ma w bieżącej liście dokumentów. `IngestReport.sourcesDeleted` podaje ich liczbę.
- `deleteStale` razem z `deleteMissingSources` to odpowiednik `cleanup: "full"` z `index()`, ale w obrębie jednego tenanta i jednej wersji indeksu. Lista dokumentów musi więc być całą bazą wiedzy tenanta.
- Pusta lista dokumentów kończy się `VALIDATION_FAILED` („No documents to ingest”) przed jakąkolwiek zmianą. Zły albo pusty katalog nie wyczyści indeksu.

## Konsekwencje

- Brak `@langchain/community` i osobnej tabeli rekordów. Stan deduplikacji to same fragmenty w `kb_chunks`.
- Drugi przebieg na tych samych plikach nie woła embeddingów (`textsEmbedded: 0`, `chunksInserted: 0`).
- Ingestion nie ma blokady na tenanta. Dwa równoległe przebiegi dla tego samego tenanta i wersji mogą nawzajem usunąć swoje fragmenty. CLI uruchamia się ręcznie, jedno na raz.
- Kontrakt portu (`tests/support/contracts/vector-index.contract.ts`) sprawdza `upsert`, `existingHashes`, `deleteStale` i `deleteMissingSources` tak samo w adapterze w pamięci i w Postgresie.
- Do `index()` z `@langchain/core/indexing` warto wrócić, gdy zajdzie któreś z poniższych:
  - lekka implementacja `RecordManagerInterface` na Postgresie pojawi się poza `@langchain/community` albo napiszemy ją sami;
  - port `VectorIndex` zostanie zastąpiony przez `VectorStore` z LangChain z filtrem tenanta i wersji;
  - ingestion obejmie źródła inne niż katalog Markdown (np. przyrostowe API), gdzie `cleanup: "incremental"` z `sourceIdKey` daje więcej niż własny kod.
