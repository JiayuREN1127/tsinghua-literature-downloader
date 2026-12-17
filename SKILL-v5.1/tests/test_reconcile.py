import importlib.util
import tempfile
import unittest
from pathlib import Path

import fitz

spec = importlib.util.spec_from_file_location('reconcile', Path(__file__).parents[1] / 'scripts/reconcile-pdfs.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ReconcileTests(unittest.TestCase):
    def test_identity_and_provisional_misassignment(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            p = root / 'provisional.pdf'
            doc = fitz.open()
            page = doc.new_page()
            page.insert_text((50, 60), 'Reliable teamwork performance evidence\n10.1234/example.2026')
            doc.save(p)
            doc.close()
            row = dict(id='P1', title='Reliable teamwork performance evidence', doi='10.1234/example.2026', path=p.name)
            before = p.read_bytes()
            self.assertEqual(module.check(row, root)['status'], 'success')
            wrong = dict(row, id='P2', title='Different unrelated citation about astronomers', doi='10.9999/wrong')
            self.assertEqual(module.check(wrong, root)['status'], 'review_required')
            self.assertEqual(p.read_bytes(), before)

    def test_skipped_and_missing_are_not_delivered(self):
        root = Path('/nonexistent')
        self.assertEqual(module.check(dict(id='P1', status='skipped', failure_reason='no access'), root)['status'], 'skipped')
        self.assertEqual(module.check(dict(id='P2', title='Missing article', path='missing.pdf'), root)['status'], 'review_required')


if __name__ == '__main__':
    unittest.main()

class EvidenceTests(unittest.TestCase):
    row = dict(title="Workplace scheduling and recovery", author="Li", year=2019, doi="10.1000/expected")

    def result(self, extra):
        t = self.row['title'] + '\n' + extra
        return module.identify(self.row, t, t)

    def test_missing_doi_needs_full_evidence(self):
        self.assertEqual(self.result("Li 2019")['identity'], 'title_author_year')
        self.assertEqual(self.result("Other 2019")['status'], 'review_required')
        self.assertEqual(self.result("Li 2022")['status'], 'review_required')

    def test_explicit_conflict_beats_title(self):
        self.assertEqual(self.result("Li 2019\nDOI: 10.1000/different")['failure_reason'], 'doi_conflict')
        self.assertFalse(self.result("10.1000/expected2")['doi_match'])

    def test_ocr_path(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as td:
            with fitz.open() as doc:
                doc.new_page()
                doc.save(Path(td)/'test.pdf')
            with patch.object(module,'ocr_first',return_value=self.row['title']+'\nLi 2019'):
                self.assertEqual(module.check(dict(self.row,path='test.pdf'),Path(td))['identity'],'ocr_title_author_year')
