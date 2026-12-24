"""หัววัดจำลองสำหรับทดสอบ: ส่งค่าผ่าน BLE ตามรูปแบบ 14 ไบต์เดียวกับเฟิร์มแวร์ ESP32"""
import asyncio, struct, sys
from bumble.core import AdvertisingData
from bumble.device import Device
from bumble.gatt import Characteristic, Service
from bumble.transport import open_transport

SVC = '7a1e0001-5d0b-4c1e-9b1a-50494c4b0001'
CHR = '7a1e0002-5d0b-4c1e-9b1a-50494c4b0001'
VALUE = struct.pack('<HhHHHHH', 284, 273, 310, 65, 42, 18, 65)

async def main():
    async with await open_transport(sys.argv[1]) as t:
        d = Device.with_hci('RooDin-TEST', 'F0:F1:F2:F3:F4:F5', t.source, t.sink)
        d.add_service(Service(SVC, [Characteristic(
            CHR, Characteristic.Properties.READ | Characteristic.Properties.NOTIFY, Characteristic.READABLE, VALUE)]))
        d.advertising_data = bytes(AdvertisingData([
            (AdvertisingData.FLAGS, bytes([6])), (AdvertisingData.COMPLETE_LOCAL_NAME, b'RooDin-TEST')]))
        await d.power_on()
        await d.start_advertising(auto_restart=True)
        print('advertising', flush=True)
        await asyncio.get_running_loop().create_future()

asyncio.run(main())
