import io
import sys
import types
import unittest
from unittest.mock import patch
from PIL import Image
from app import app, background_session, refine_cutout_edges, enhance_portrait, soften_skin

class StudioWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_page_and_health(self):
        self.assertEqual(self.client.get('/health').json, {'status': 'ok'})
        response = self.client.get('/')
        self.assertEqual(response.status_code, 200)
        for name in ('uploadNext', 'cropNext', 'backgroundNext', 'generate',
                     'startOver', 'cropCanvas', 'processStatus', 'download', 'beauty', 'showBefore', 'showAfter', 'autoStatus', 'retryAuto'):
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

    def test_edge_cleanup(self):
        image = Image.new('RGBA', (40, 40), (255, 255, 255, 0))
        image.paste((35, 25, 20, 255), (10, 10, 30, 30))
        image.paste((230, 230, 230, 128), (9, 10, 10, 30))
        result = refine_cutout_edges(image)
        self.assertEqual(result.getpixel((20, 20)), (35, 25, 20, 255))
        self.assertEqual(result.getpixel((0, 0))[3], 0)
        self.assertLess(result.getpixel((9, 20))[0], 230)
        self.assertGreater(result.getpixel((9, 20))[3], 0)

    def test_enhancement_preserves_alpha_and_dimensions(self):
        image = Image.new('RGBA', (40, 40), (0, 0, 0, 0))
        image.paste((120, 85, 65, 255), (10, 10, 30, 30))
        result = soften_skin(enhance_portrait(image), 35)
        self.assertEqual(result.size, image.size)
        self.assertEqual(result.getchannel('A').tobytes(), image.getchannel('A').tobytes())
        self.assertGreater(result.getpixel((20, 20))[0], 120)

    def test_near_opaque_pale_hair_fringe(self):
        image = Image.new('RGBA', (48, 48), (255, 255, 255, 0))
        image.paste((30, 24, 20, 255), (12, 12, 36, 36))
        image.paste((220, 220, 215, 250), (12, 14, 13, 34))
        result = refine_cutout_edges(image)
        self.assertLess(result.getpixel((12, 24))[0], 150)
        self.assertLess(result.getpixel((12, 24))[3], 250)
        self.assertEqual(result.getpixel((24, 24)), (30, 24, 20, 255))

    def test_red_skin_correction(self):
        image = Image.new('RGBA', (48, 48), (0, 0, 0, 0))
        image.paste((210, 125, 105, 255), (10, 10, 38, 38))
        result = enhance_portrait(image)
        before = image.getpixel((24, 20))
        after = result.getpixel((24, 20))
        self.assertLess(after[0]-after[1], before[0]-before[1])
        self.assertEqual(result.getchannel('A').tobytes(), image.getchannel('A').tobytes())

    def test_strength_zero_preserves_pixels(self):
        image = Image.new('RGBA', (48, 48), (160, 95, 70, 255))
        self.assertEqual(enhance_portrait(image, 0).tobytes(), image.tobytes())

    def test_adaptive_shadows(self):
        image = Image.new('RGBA', (80, 80), (180, 125, 100, 255))
        image.paste((115, 75, 60, 255), (0, 0, 40, 80))
        result = enhance_portrait(image, 100)
        self.assertGreater(sum(result.getpixel((15, 25))[:3]), sum(image.getpixel((15, 25))[:3]))
        self.assertEqual(result.getchannel('A').tobytes(), image.getchannel('A').tobytes())

    def test_automatic_portrait_api(self):
        # Synthetic cutout tests framing and retouch integration without model downloads.
        fake = types.SimpleNamespace(new_session=lambda name: object(),
                                     remove=lambda image, session: image)
        source = Image.new('RGBA', (400, 800), (0, 0, 0, 0))
        source.paste((150, 105, 75, 255), (150, 90, 250, 230))
        source.paste((30, 40, 50, 255), (100, 230, 300, 720))
        data = io.BytesIO()
        source.save(data, 'PNG')
        data.seek(0)
        background_session.cache_clear()
        try:
            with patch.dict(sys.modules, {'rembg': fake}):
                response = self.client.post('/api/process', data={
                    'photo': (data, 'portrait.png'), 'manual_crop': 'false',
                    'auto_enhance': 'true', 'beauty': '65', 'size': '35x45',
                    'background': 'blue'})
                self.assertEqual(response.status_code, 200)
                with Image.open(io.BytesIO(response.data)) as result:
                    self.assertEqual(result.size, (413, 531))
                    self.assertEqual(result.info.get('dpi'), (300, 300))
        finally:
            background_session.cache_clear()

    def test_missing_photo(self):
        self.assertEqual(self.client.post('/api/process').status_code, 400)

if __name__ == '__main__':
    unittest.main()
