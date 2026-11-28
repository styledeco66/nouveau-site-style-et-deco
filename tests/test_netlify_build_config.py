from pathlib import Path
import tomllib
import unittest


NETLIFY_CONFIG = Path(__file__).resolve().parents[1] / "netlify.toml"


class NetlifyBuildConfigurationTests(unittest.TestCase):
    def test_publish_directory_is_the_deployed_site_directory(self):
        config = tomllib.loads(NETLIFY_CONFIG.read_text(encoding="utf-8"))
        self.assertEqual(config["build"]["publish"], "sitesite-template")

    def test_internal_links_are_not_rewritten_by_netlify(self):
        config = tomllib.loads(NETLIFY_CONFIG.read_text(encoding="utf-8"))
        self.assertIs(config["build"]["processing"]["html"]["pretty_urls"], False)


if __name__ == "__main__":
    unittest.main()
