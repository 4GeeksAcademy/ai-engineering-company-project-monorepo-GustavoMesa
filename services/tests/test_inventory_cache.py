import unittest
from unittest.mock import patch

from src.inventory.cache import SimpleCache, get_cache
from src.inventory.router import MovementCreate, create_movement, get_movements


class MovementCacheTests(unittest.TestCase):
    def setUp(self):
        self.cache = get_cache()
        self.cache.clear()
        self.addCleanup(self.cache.clear)

    def test_only_public_fields_are_returned_and_cached(self):
        movement = {
            "id": "movement-1",
            "product_id": "product-1",
            "location_id": "location-1",
            "movement_type": "ENTRADA",
            "quantity": 3,
            "created_at": "2026-12-09T00:00:00Z",
            "unit_price": 12.5,
            "reference": "internal-reference",
            "notes": "internal-note",
        }
        expected_fields = {
            "id",
            "product_id",
            "location_id",
            "movement_type",
            "quantity",
            "created_at",
        }

        with patch(
            "src.inventory.router.service.get_historial",
            return_value=[movement],
        ):
            result = get_movements("product-1", "location-1")

        cached_result = self.cache.get("movements:product-1:location-1")

        self.assertEqual(expected_fields, set(result[0]))
        self.assertEqual(result, cached_result)

    def test_cache_entry_expires_after_ttl(self):
        cache = SimpleCache()

        with patch("src.inventory.cache.time.time") as mock_time:
            mock_time.return_value = 100
            cache.set("test:key", "value", ttl_seconds=10)
            mock_time.return_value = 111

            self.assertIsNone(cache.get("test:key"))

    def test_create_movement_invalidates_affected_stock_and_history(self):
        self.cache.set("stock:product-1:location-1", {"current_stock": 10})
        self.cache.set("movements:product-1:location-1", [{"id": "old"}])
        self.cache.set("stock:product-2:location-1", {"current_stock": 5})
        movement = MovementCreate(
            product_id="product-1",
            location_id="location-1",
            movement_type="ENTRADA",
            quantity=2,
        )

        with patch(
            "src.inventory.router.service.registrar_movimiento",
            return_value={"id": "movement-1"},
        ):
            create_movement(movement)

        self.assertIsNone(self.cache.get("stock:product-1:location-1"))
        self.assertIsNone(self.cache.get("movements:product-1:location-1"))
        self.assertEqual(
            {"current_stock": 5},
            self.cache.get("stock:product-2:location-1"),
        )