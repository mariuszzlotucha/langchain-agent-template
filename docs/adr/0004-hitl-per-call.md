# ADR 0004: Zatwierdzanie zwrotów przez HITL w trybie `per_call`

Data: 2026-12-06

Status: przyjęta

## Kontekst

Agent rozmowy (`conversationAgent`) dostaje narzędzie `request_refund` (zadania 5.2, 5.3, wycinek S-06). Zwrot powyżej `REFUND_AUTO_APPROVE_LIMIT_MINOR` musi czekać na decyzję człowieka. Na decyzję czeka też zwrot, którego kwoty i ticketu nie podał pracownik (`refundNeedsApproval`, zadanie 11.15).

`humanInTheLoopMiddleware` z `langchain` ma dwa tryby:

- `batched` (domyślny): jedno przerwanie na odpowiedź modelu ze wszystkimi wywołaniami do zatwierdzenia, w `afterModel`. Wznowienie przyjmuje listę decyzji w kolejności wywołań. Edycję sprawdza tylko opcjonalny `argsSchema` w JSON Schema, a edycja może zmienić nazwę narzędzia.
- `per_call`: jedno przerwanie na wywołanie, w `wrapToolCall`, z wartością `{ type: "tool_approval", tool_call_id, name, args, description }`. LangGraph sprawdza decyzję przed zapisem: edycja nie zmieni narzędzia, a jej argumenty przechodzą schemat Zod narzędzia. Zła decyzja rzuca `MiddlewareError` z `cause` `ZodError` i nie jest zapisana, więc przerwanie czeka dalej (ustalenie 3 w `docs/plan-implementacji/ustalenia.md`).

## Decyzja

Wybieramy `per_call`.

- HITL działa tylko w `conversationAgent`, który ma checkpointer. `supportAgent` (`/v1/chat`) nie ma checkpointera ani `request_refund`.
- Kolejność w stosie (`src/middleware/stack.ts`): ogólny limit narzędzi, limit `request_refund` (`runLimit: 1`, `exitBehavior: "continue"`), HITL, `ToolErrorSanitizer`. Limity działają w `afterModel`, a HITL w `per_call` tylko w `wrapToolCall`. Wywołanie `request_refund` liczy się więc przed przerwaniem, licznik przeżywa wznowienie, a druga próba po odrzuceniu w tym samym biegu jest blokowana bez nowego przerwania (zadanie 11.24). HITL stoi przed `ToolErrorSanitizer`, bo w `wrapToolCall` pierwsze middleware jest najbardziej zewnętrzne.
- Predykat `when` to `refundNeedsApproval` na argumentach wywołania i historii wiadomości. Uruchamia się ponownie przy wznowieniu, więc nie czyta niczego, co może się zmienić między przerwaniem a decyzją. Ten sam predykat ustala `approvedBy` w narzędziu.
- Opis przerwania to pakiet decyzji (`createRefundApprovalDescription`, zadanie 11.26): kwota, ticket, stan ticketu w chwili propozycji, zredagowany powód oznaczony jako tekst od modelu i źródło polecenia.
- Kto decyduje, mówi `APPROVAL_POLICY` (`src/agents/support/approval-policy.ts`). Odrzucić może każdy z dostępem do rozmowy. Zatwierdzić albo edytować może tylko właściciel rozmowy z rolą `refund:approve`. Edycja zmienia tylko `amountMinor` i `reason`.
- Odrzucenie bez komunikatu pracownika wysyła modelowi `defaultRejectMessage`, który mówi, że wywołania nie wykonano i nic nie czeka na decyzję, żeby go nie ponawiać w tej turze i powiedzieć pracownikowi, że operacji nie wykonano, a sprawa wymaga ręcznej weryfikacji. Prompt agenta zabrania po odrzuconym `request_refund` twierdzić, że prośbę wysłano, że czeka albo że ktoś musi ją zatwierdzić. Odpowiedź końcowa, która mimo to tak mówi, dostaje ostrzeżenie `PENDING_REFUND_CLAIM` i `needsHuman: true` (zmiana `expired-approval-reply`).

## Konsekwencje

- Wznowienie to `Command({ resume: { [interruptId]: decision } })`, z decyzją w kształcie `per_call` (`{ type: "approve" }`, `{ type: "edit", edited_action: { name, args } }`, `{ type: "reject", message? }`).
- API przyjmuje jedną decyzję na żądanie. Przy kilku decyzjach naraz jedna zła może przerwać wznowienie, gdy narzędzia z pozostałych już się wykonały, a ponowienie wykonałoby je drugi raz (dokumentacja `humanInTheLoopMiddleware`).
- Nowa wiadomość w rozmowie z czekającym zatwierdzeniem kończy się `409 APPROVAL_PENDING`, bez wywołania modelu. Wznowienie zwykłą wiadomością zostawiłoby przerwanie bez odpowiedzi.
- Zatwierdzenie nie czeka bez limitu (T23, opcja 2, zmiana `approval-ttl`). Wygasa po `APPROVAL_TTL_HOURS` (domyślnie 168 h) od `createdAt` checkpointu z przerwaniem (ustalenie 85). Każda decyzja dla wygasłego zatwierdzenia wznawia bieg z odrzuceniem `EXPIRED_REJECT_MESSAGE` (zatwierdzenie wygasło przed decyzją, zwrotu nie wykonano, nic nie czeka na zatwierdzenie) i daje `409 APPROVAL_EXPIRED`. Przy `409` nie ma odpowiedzi końcowej, więc kontrola `PENDING_REFUND_CLAIM` tu nie działa; chronią tekst wiadomości i reguła w prompcie. Wygaśnięcie jest sprawdzane przed `APPROVAL_POLICY`, a polityka ocenia wtedy odrzucenie, nie decyzję z żądania: odrzucić może każdy z dostępem do rozmowy. `GET` rozmowy pokazuje `expiresAt` i `expired` przy każdym czekającym zatwierdzeniu. Audyt wygaśnięcia przy usuwaniu rozmów należy do zadania 11.17.
- Zatwierdzenie nie jest unieważniane, gdy ticket zmienił się od propozycji (T24, opcja 1). Chronią reguły domeny sprawdzane przy zapisie (`recordRefund`) i `ticketNow` pokazywany obok opisu.
- Zatwierdzanie przez kogoś innego niż właściciel rozmowy (np. `support:lead` w kolejce zatwierdzeń) wymaga osobnego modelu własności rozmów i jest poza zakresem.
- Argumenty zapisane w checkpoincie przez starszą wersję narzędzia muszą przejść schemat nowej. Każde narzędzie z `APPROVAL_POLICY` ma pliki w `tests/fixtures/pending-approvals/` (zadanie 11.24).
- Zdarzenie SSE `approval_required` niesie tylko `interruptId`, `toolName` i `allowedDecisions`. Argumenty i opis zawierają tekst od modelu, więc klient czyta je z `GET` rozmowy.
- Każda decyzja, która doszła do wznowienia, i edycja pola spoza `editableArgs` dostają wpis `approval.decided` z `outcome`: `applied` (wznowienie się udało), `invalid` (decyzję odrzuciła polityka albo schemat narzędzia; wpis ma tylko nazwy odrzuconych argumentów w `rejectedArgs`), `failed` z `errorCode` (wznowienie skończyło się innym błędem, np. `RUN_TIMEOUT`, `RUN_ABORTED` albo błędem modelu) albo `expired` (zatwierdzenie wygasło; `errorCode`, gdy wznowienie z odrzuceniem skończyło się błędem). Po błędzie wznowienia `request_refund` sprawdzamy ticket: gdy ma zwrot o `refundIdFor(threadId, toolCallId)`, wpis to `applied` z `errorCode`, a nie `failed`. Dlatego `PendingApproval` ma `toolCallId`.
- `args` edycji to ścisły obiekt (`ticketId`, `amountMinor`, `reason`). Nieznany klucz daje `400` przed audytem, więc dowolne dane nie trafiają do `audit_events`.
