import io
import sys
import types
import unittest
from unittest.mock import patch
from PIL import Image
from app import app, background_session

class StudioWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_page_and_health(self):
        self.assertEqual(self.client.get('/health').json, {'status': 'ok'})
        response = self.client.get('/')
        self.assertEqual(response.status_code, 200)
        for name in ('uploadNext', 'cropNext', 'backgroundNext', 'generate',
                     'startOver', 'cropCanvas', 'processStatus', 'download'):
            self.assertIn(('id="' + name + '"').encode(), response.data)

    def test_manual_crop_outputs(self):
        # Stub model inference: verifies Flask/Pillow integration, not AI quality.
        fake = types.SimpleNamespace(new_session=lambda name: object(),
                                     remove=lambda image, session: image)
        background_session.cache_clear()
        try:
            with patch.dict(sys.modules, {'rembg': fake}):
                for size, dimensions in [('35x45', (413, 531)), ('2x2', (600, 600)),
                                         ('25x35', (295, 413))]:
                    for background in ('white', 'blue'):
                        with self.subTest(size=size, background=background):
                            source = io.BytesIO()
                            Image.new('RGBA', dimensions, (0, 0, 0, 0)).save(source, 'PNG')
                            source.seek(0)
                            result = self.client.post('/api/process', data={
                                'photo': (source, 'crop.png'), 'manual_crop': 'true',
                                'size': size, 'background': background,
                                'smooth': '0', 'brightness': '0',
                            })
                            self.assertEqual(result.status_code, 200)
                            self.assertEqual(result.mimetype, 'image/jpeg')
                            with Image.open(io.BytesIO(result.data)) as image:
                                self.assertEqual(image.size, dimensions)
                                self.assertEqual(image.info.get('dpi'), (300, 300))
                                expected = (255, 255, 255) if background == 'white' else (22, 137, 223)
                                self.assertTrue(all(abs(a-b) <= 3 for a,b in zip(image.getpixel((0,0)), expected)))
        finally:
            background_session.cache_clear()

    def test_missing_photo(self):
        self.assertEqual(self.client.post('/api/process').status_code, 400)

if __name__ == '__main__':
    unittest.main()
