"""Génère les PDF de test. Nécessite reportlab, pillow, matplotlib et pdftoppm."""
import subprocess, tempfile
from pathlib import Path
from matplotlib.figure import Figure
from matplotlib.patches import PathPatch
from matplotlib.textpath import TextPath
from PIL import Image
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

OUT = Path(__file__).parent / "fixtures"
W, H = A4
BODY = [
    "La lecture à voix haute aide à comprendre un document long. Elle",
    "permet aussi de se reposer les yeux. Mme Durand écoute ses dos-",
    "siers pendant ses trajets. Est-ce pratique ? Oui, tout à fait.",
]

def text_page(c, title):
    c.setFont("Helvetica-Bold", 22); c.drawString(70, H - 100, title)
    c.setFont("Helvetica", 13)
    for i, line in enumerate(BODY):
        c.drawString(70, H - 150 - i * 20, line)

with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    c = canvas.Canvas(str(OUT / "non-aplati.pdf"), pagesize=A4, invariant=1)
    text_page(c, "Rapport annuel")
    c.drawString(70, H - 260, "Nom du client :")
    c.acroForm.textfield(name="nom", value="Camille Bernard", x=180, y=H - 266, width=200, height=20)
    c.showPage(); text_page(c, "Deuxième partie"); c.save()

    c = canvas.Canvas(str(tmp / "src.pdf"), pagesize=A4, invariant=1)
    text_page(c, "Contrat de service"); c.showPage(); text_page(c, "Conditions de vente"); c.save()
    subprocess.run(["pdftoppm", "-r", "200", "-gray", str(tmp / "src.pdf"), str(tmp / "p")], check=True)
    c = canvas.Canvas(str(OUT / "aplati.pdf"), pagesize=A4, invariant=1)
    for i, png in enumerate(sorted(tmp.glob("p-*.pgm"))):
        # Léger biais, comme un vrai scan.
        Image.open(png).rotate(0.7, fillcolor=245).save(tmp / "s.jpg", quality=55)
        c.drawImage(ImageReader(str(tmp / "s.jpg")), 0, 0, W, H)
        if i == 1:
            c.setFont("Helvetica", 8)
            c.drawString(70, 30, "Signé électroniquement par Jeanne Martin le 3 mars 2026")
        c.showPage()
    c.save()

    # Texte converti en tracés vectoriels : ni texte, ni image.
    fig = Figure(figsize=(W / 72, H / 72))
    ax = fig.add_axes((0, 0, 1, 1)); ax.set(xlim=(0, W), ylim=(0, H)); ax.axis("off")
    for y, size, line in [(H - 100, 22, "Texte en tracés")] + [(H - 150 - i * 20, 13, l) for i, l in enumerate(BODY)]:
        ax.add_patch(PathPatch(TextPath((70, y), line, size=size), color="black", lw=0))
    fig.savefig(OUT / "aplati-traces.pdf", metadata={"CreationDate": None})
