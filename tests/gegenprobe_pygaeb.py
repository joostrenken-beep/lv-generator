"""Gegenprobe der erfundenen Testdateien mit der unabhängigen Bibliothek pyGAEB (nur Entwicklung).

    pip install pygaeb && npm run testdaten -- <Ordner> && python tests/gegenprobe_pygaeb.py <Ordner>
"""
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from pygaeb import GAEBParser

for datei in sorted(Path(sys.argv[1]).glob("*.x8*")):
    doc = GAEBParser.parse(str(datei))
    pos = list(doc.award.boq.iter_items())
    # pyGAEB kennt ALNSerNo nicht; Alternativpositionen daher hier über den Text ausnehmen.
    summe = sum(
        (p.total_price for p in pos
         if p.total_price is not None
         and "Gleitschienen" not in (p.short_text or "")
         and not (p.item_type.value == "Eventual" and str(getattr(p.provis, "value", "")) != "WithTotal")),
        Decimal(0))
    falsch = [p.full_oz for p in pos if p.qty and p.unit_price is not None and p.item_type.value != "Markup"
              and (p.qty * p.unit_price).quantize(Decimal("0.01"), ROUND_HALF_UP) != p.total_price]
    info = doc.award.boq.boq_info
    total = info.totals.total if info and info.totals else None
    print(f"{datei.name}: {doc.source_version.value} {doc.exchange_phase.value} Positionen={len(pos)} "
          f"Summe={summe} Total={total} GP-Fehler={len(falsch)} Kurztexte={sum(bool(p.short_text) for p in pos)}")
