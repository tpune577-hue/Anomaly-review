# กะสอง · เว็บรีวิวความผิดปกติ

เว็บให้ทีมรีวิวภาพ/วิดีโอความผิดปกติทีละชิ้นแบบปัดซ้าย-ขวา พร้อมความเห็น และหน้าภาพรวม

โฟลเดอร์นี้ **สร้างอัตโนมัติ** จาก `tools/review_site/build.py` ในโปรเจกต์เกม อย่าแก้ไฟล์ใน `public/` ตรง ๆ
ให้แก้ที่ `tools/review_site/` แล้วรัน build ใหม่

## อัปเดตไฟล์ให้ทีมดู

```bash
cd ~/Desktop/Anomoly
python3 tools/review_site/build.py
cd build/review_site
git add -A && git commit -m "อัปเดตไฟล์รีวิว" && git push
```

GitHub Actions จะ deploy ขึ้น GitHub Pages ให้เองใน 1–2 นาที

## ความเห็นเก็บที่ไหน

ใน Google Sheet ของทีม (แท็บ `reviews`) ผ่าน Apps Script (`tools/review_site/apps_script/Code.gs` ในโปรเจกต์เกม)
ทีมไม่ต้องมีบัญชี แค่ใส่ชื่อกับรหัสทีมในหน้าเว็บครั้งเดียว
