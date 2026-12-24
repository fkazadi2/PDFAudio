"""Génère les PDF de test. Nécessite reportlab, pillow, numpy, matplotlib et pdftoppm."""
import subprocess, tempfile
from pathlib import Path
from matplotlib.figure import Figure
from matplotlib.patches import PathPatch
from matplotlib.textpath import TextPath
import numpy as np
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

    # Vrai texte aux lettres espacées : l'extraction directe l'épelle.
    c = canvas.Canvas(str(OUT / "lettres-espacees.pdf"), pagesize=A4, invariant=1)
    c.setFont("Helvetica", 11)
    for i, line in enumerate(BODY):
        c.drawString(50, H - 150 - i * 20, line, charSpace=2.5)
    c.save()

    # Scans difficiles : 1) ombre et grain, 2) page couchée, 3) deux colonnes.
    c = canvas.Canvas(str(tmp / "src.pdf"), pagesize=A4, invariant=1)
    text_page(c, "Page sombre"); c.showPage(); text_page(c, "Page couchée"); c.showPage()
    c.setFont("Helvetica", 9)
    LEFT = ["Le premier article décrit les règles du", "service. Il précise les horaires et les", "tarifs. Chaque client reçoit une copie", "du document. Les demandes sont traitées", "en deux jours. Le support reste gratuit", "pendant toute la durée du contrat."]
    RIGHT = ["Le second article traite des données", "personnelles. Elles restent protégées", "et ne sont jamais vendues. Chacun peut", "demander leur suppression. La réponse", "arrive sous un mois. Un responsable est", "nommé pour suivre ces questions."]
    for i, (a, b) in enumerate(zip(LEFT, RIGHT)):
        c.drawString(70, H - 100 - i * 13, a); c.drawString(250, H - 100 - i * 13, b)
    c.save()
    subprocess.run(["pdftoppm", "-r", "200", "-gray", str(tmp / "src.pdf"), str(tmp / "d")], check=True)
    c = canvas.Canvas(str(OUT / "scan-difficile.pdf"), pagesize=A4, invariant=1)
    rng = np.random.default_rng(1)
    for i, path in enumerate(sorted(tmp.glob("d-*.pgm"))):
        im = Image.open(path)
        if i == 0:
            shade = np.linspace(0.4, 0.95, im.width)[None, :]
            grain = rng.normal(0, 14, (im.height, im.width))
            im = Image.fromarray(np.clip(np.asarray(im, float) * shade + grain, 0, 255).astype("uint8"))
        if i == 1:
            im = im.rotate(90, expand=True)
        im.save(tmp / "s.jpg", quality=55)
        w, h = (H, W) if i == 1 else (W, H)
        c.setPageSize((w, h)); c.drawImage(ImageReader(str(tmp / "s.jpg")), 0, 0, w, h); c.showPage()
    c.save()

    # Document mis en page : titre aux lettres espacées, filigrane, liste et numéros enregistrés à la fin.
    c = canvas.Canvas(str(OUT / "mise-en-page.pdf"), pagesize=A4, invariant=1)
    for n in (1, 2):
        c.saveState(); c.translate(150, 300); c.rotate(35); c.setFont("Helvetica", 60); c.setFillGray(0.9)
        c.drawString(0, 0, "BROUILLON", charSpace=12); c.restoreState()
        c.setFont("Helvetica-Bold", 8)
        x = 70
        for word in ("NOTE", "DE", "SYNTHÈSE"):
            c.drawString(x, H - 80, word, charSpace=3); x += c.stringWidth(word) + 3 * len(word) + 6
        c.setFont("Helvetica-Bold", 16); c.drawString(100, H - 120, f"Chapitre {n}")
        c.setFont("Helvetica", 11)
        c.drawString(70, H - 150, "Voici les points à retenir dans ce document :")
        c.drawString(70, H - 230, "Cette conclusion vient après la liste. Elle parle de la sous-")
        c.drawString(70, H - 245, "traitance et se termine ici.")
        for i, item in enumerate(("Le premier point est simple.", "Le second point est important.")):
            c.drawString(90, H - 175 - i * 20, item); c.drawString(72, H - 175 - i * 20, str(i + 1))
        c.setFont("Helvetica-Bold", 11); c.drawString(72, H - 120, f"0{n}")
        c.setFont("Helvetica", 6); c.drawString(70, 20, f"Pied de page répété - {n}"); c.showPage()
    c.save()
