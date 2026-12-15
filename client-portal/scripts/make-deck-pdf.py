"""Makes "<deck name>.pdf" from the bundled deck: one page per slide, 1920x1080, vector text.
Usage: python3 make-pdf.py "<bundled deck>.html" "<out>.pdf"   (needs: pip install playwright pypdf; playwright install chromium)"""
import sys, io
from playwright.sync_api import sync_playwright
from pypdf import PdfWriter, PdfReader
src, out = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1920, 'height': 1080}, reduced_motion='reduce')
    pg.emulate_media(media='screen')
    pg.goto('file://' + __import__('os').path.abspath(src) + '#1'); pg.wait_for_timeout(1500)
    n = pg.evaluate("document.querySelectorAll('.slide').length")
    w = PdfWriter()
    for i in range(1, n + 1):
        pg.evaluate(f"location.hash='#{i}'"); pg.wait_for_timeout(900)
        data = pg.pdf(width='1920px', height='1080px', print_background=True, page_ranges='1', margin={'top': '0', 'right': '0', 'bottom': '0', 'left': '0'})
        w.add_page(PdfReader(io.BytesIO(data)).pages[0])
    w.add_metadata({'/Title': 'TUT beauty hub — Pitch Deck'})
    w.write(out); b.close()
print(out, n, 'pages')
