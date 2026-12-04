from pathlib import Path
import unittest


REDIRECTS = Path(__file__).resolve().parents[1] / "sitesite-template" / "_redirects"


class PerpignanCanonicalRedirectTests(unittest.TestCase):
    def test_extensionless_perpignan_redirects_permanently_to_canonical_url(self):
        rules = REDIRECTS.read_text(encoding="utf-8").splitlines()
        self.assertIn("/perpignan /perpignan.html 301!", rules)

    def test_realisations_has_no_dead_wildcard_rule(self):
        rules = REDIRECTS.read_text(encoding="utf-8").splitlines()
        self.assertIn("/realisations /realisations/ 301", rules)
        self.assertFalse([r for r in rules if r.startswith("/realisations/") and "*" in r.split()[0]])

    def test_former_facade_project_url_redirects_to_current_page(self):
        rules = REDIRECTS.read_text(encoding="utf-8").splitlines()
        self.assertIn(
            "/realisations/facade-eclatante-perpignan/ /realisations/ravalement-facade-immeuble-perpignan/ 301", rules
        )


class FormerContactRedirectTests(unittest.TestCase):
    def test_former_contact_page_redirects_permanently_to_home_contact_section(self):
        rules = REDIRECTS.read_text(encoding="utf-8").splitlines()
        self.assertIn("/contact/ /#contact 301", rules)
        home = (REDIRECTS.parent / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="contact"', home)

    def test_former_project_pages_without_equivalent_stay_404(self):
        sources = [r.split()[0] for r in REDIRECTS.read_text(encoding="utf-8").splitlines() if r.strip() and not r.startswith("#")]
        self.assertNotIn("/realisations/rodes/", sources)
        self.assertNotIn("/realisations/reagreage-fibre-special/", sources)


if __name__ == "__main__":
    unittest.main()
