<p align="center">
  <a href="https://ga-mo.github.io/twin/th/"><img src="site/public/favicon.svg" width="80" height="80" alt="twin"></a>
</p>

<h1 align="center">twin</h1>

<p align="center">
  <b>agent ของคุณเองใน Claude Code</b><br>
  รู้ว่ามีงานอะไรค้าง ตัดสินใจแบบคุณ<br>
  และขออนุญาตก่อนทำเรื่องที่คุณยังไม่ไว้ใจให้ทำ
</p>

<p align="center">
  <a href="https://ga-mo.github.io/twin/th/"><img alt="Website" src="https://img.shields.io/badge/website-ga--mo.github.io%2Ftwin-1a73d9?style=flat-square"></a>
  <a href="https://ga-mo.github.io/twin/th/docs"><img alt="Docs" src="https://img.shields.io/badge/docs-%E0%B9%84%E0%B8%97%E0%B8%A2%20%C2%B7%20English-1a73d9?style=flat-square"></a>
  <a href="CHANGELOG.md"><img alt="Version" src="https://img.shields.io/github/v/tag/GA-MO/twin?sort=semver&label=version&color=1a73d9&style=flat-square"></a>
  <img alt="Bun 1.3+" src="https://img.shields.io/badge/bun-1.3%2B-555?style=flat-square&logo=bun&logoColor=white">
  <img alt="macOS, Linux, Windows" src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-555?style=flat-square">
</p>

<p align="center">
  <a href="https://ga-mo.github.io/twin/th/"><b>เว็บไซต์</b></a> ·
  <a href="https://ga-mo.github.io/twin/th/docs/install">ติดตั้ง</a> ·
  <a href="https://ga-mo.github.io/twin/th/docs">เอกสาร</a> ·
  <a href="README.md">English</a>
</p>

<br>

<a href="https://ga-mo.github.io/twin/th/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.th.webp">
    <img alt="session ของ Claude Code ในโฟลเดอร์ my-twin มี brief บอกงานที่รอคุณ agent ตอบว่ามีอะไรค้าง และการ์ดขออนุมัติรออยู่เหนือช่องพิมพ์" src=".github/readme/hero-light.th.webp">
  </picture>
</a>

<p align="center"><a href="https://ga-mo.github.io/twin/th/"><b>ดูทั้งหมดบนเว็บไซต์ →</b></a></p>

---

twin คือ repo ที่คุณ clone ครั้งเดียว เปิดใน Claude Code (แท็บ Code ของ Claude Desktop หรือ `claude` ในเทอร์มินัล) แล้ว session นั้นคือ agent ของคุณ ก่อนคุณพิมพ์อะไร มันอ่านประชุม project โน้ต และงานที่ส่งไปแล้ว โหลดตัวตนของคุณจากไฟล์ที่เป็นของคุณคนเดียว และส่งงานโค้ดไปทำใน repo อื่นด้วย worker ที่ไม่ชนกับงานที่คุณทำอยู่

ไม่มีอะไรรันบน cloud ไม่มี daemon ไม่มีฐานข้อมูล [หน้าเว็บ](#เห็นทั้งหมดพร้อมกันในเบราว์เซอร์)รันจากเครื่องคุณเองเฉพาะตอนที่เปิดไว้ ตัวตน โน้ต และ journal ของคุณอยู่ในเครื่องคุณ และไม่ถูกส่งไปที่ repo ต้นทางที่คุณ `git pull`

## เห็นทั้งหมดพร้อมกันในเบราว์เซอร์

กด **Web** เหนือช่องพิมพ์ หรือพิมพ์ `/twin-web` หน้าเดียวเห็นทุกแชต worker ที่แต่ละแชตส่งไป และตอนนี้แต่ละตัวทำอะไรอยู่ งานที่กำลังทำบอกว่าทำอะไรล่าสุดและอยู่ขั้นไหน งานที่รอคุณมีคำถามกับปุ่มตอบอยู่บนการ์ดเลย และตัวเลขบนเส้นบอกว่า agent ตอบงานนั้นแทนคุณกี่ครั้ง ถ้าอนุญาตให้ twin อ่านแชต แชตที่เปิดอยู่และรอคุณก็ขึ้นคำถามตรงนั้นด้วย

<a href="https://ga-mo.github.io/twin/th/docs/web-page"><img alt="หน้า Live คุณอยู่บนสุด ใต้คุณมีสองแชต และใต้แชตมี worker สามตัว ตัวหนึ่งทำเสร็จแล้วและขอ push มีปุ่ม Approve the push อีกสองตัวกำลังทำงาน พร้อม agent ที่ส่งต่อไป" src="site/public/web/live.webp"></a>

<table>
  <tr>
    <td width="50%"><img alt="หน้า Notes ขึ้นต้นด้วยโน้ตที่รอคุณ และเปิดโน้ตหนึ่งใบไว้ข้างกัน" src="site/public/web/notes.webp"></td>
    <td width="50%"><img alt="หน้า Growth เรื่องที่คุณสอน 12 จาก 17 เรื่องติดตัว agent แล้ว วาดเป็นจุดรอบตัวมัน พร้อมเรื่องที่ควรทำต่อ" src="site/public/web/growth.webp"></td>
  </tr>
  <tr>
    <td valign="top"><b>Notes</b><br>ใบไหนรอคุณ เคยตัดสินใจอะไรไว้เพราะอะไร ค้นได้ทุกใบ และกดปิดได้เลย</td>
    <td valign="top"><b>Growth</b><br>เรื่องที่คุณสอน agent เรื่องที่มันยังพลาด และทุกคำตอบที่มันตอบแทนคุณ</td>
  </tr>
</table>

**Projects** บอกว่าแต่ละโปรเจกต์มีอะไรรออยู่ ส่วน **Profile** บอกว่า agent ทำอะไรเองได้ และมันเข้าใจว่าคุณเป็นใคร แล้วเลือกตัวการ์ตูนได้ 19 แบบ หน้านี้รันในเครื่องคุณเท่านั้น [ดูครบทุกหน้าพร้อมรูป →](https://ga-mo.github.io/twin/th/docs/web-page)

### เพิ่มสิ่งที่คุณอยากเห็น

กด **+** ที่แถบบนแล้วพิมพ์ เช่น ค่าเงินดอลลาร์ อีกกี่วันจะไปเที่ยว commit ที่ลืม push agent วาด widget มา 3 แบบ คุณเลือกหนึ่งแบบ แล้วมันไปอยู่บนหน้าของคุณเอง ลากย้ายได้ เอาออกได้ อยากได้ตัวละครหรือปุ่มของตัวเองก็ขอแบบเดียวกัน และ[อัปเดตแล้วไม่พัง](https://ga-mo.github.io/twin/th/docs/own-pages)

<a href="https://ga-mo.github.io/twin/th/docs/own-pages"><img alt="หน้าของเจ้าของมี 9 widget เช่น จรวดของงานที่พร้อม push ราคาทอง ฝุ่นในกรุงเทพ และคอนเสิร์ตเล็กๆ ตัว agent ยืนอยู่บนจรวดเพราะมีงานรอคำตอบ" src="site/public/web/own-page.webp"></a>

## เปิดคุยครั้งไหน ก็เริ่มจาก brief

collector ตัวเล็กๆ (ปฏิทิน, project, โน้ต, run, ช่องโหว่ของ dependency, disk, ข่าวรายวัน, ทบทวนเรื่องที่ตัวเองพลาดซ้ำทุกวัน) อ่านวันของคุณไว้ในเบื้องหลัง พอเปิด session hook ตัวเดียวจะเรียงทุกอย่างที่เจอเป็นรายการสั้นๆ คำตอบแรกจึงมาจากวันของคุณจริง ไม่ได้เริ่มจากศูนย์ เปิดปิด collector แต่ละตัวได้เอง

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/brief-dark.th.webp">
  <img alt="ตัวอย่าง brief แต่ละบรรทัดมีชื่อ collector ที่อยู่เบื้องหลัง เช่น calendar, runs, notes, disk, projects, deps" src=".github/readme/brief-light.th.webp">
</picture>

## มันเรียนรู้ว่าคุณตัดสินใจอย่างไร

วันแรกพิมพ์ `onboard` ถ้าคุณอนุญาต มันจะอ่านประวัติที่คุณเคยคุยกับ Claude ไฟล์ export จาก claude.ai หรือ commit ของคุณ แล้วเสนอกฎจากสิ่งที่คุณทำจริงทีละข้อ พร้อมข้อความที่คุณเคยพิมพ์เป็นหลักฐาน ถ้ามีประวัติน้อย มันจะถามจากสถานการณ์จริงที่เพิ่งเกิดแทน ครั้งละ 5 ข้อ อะไรที่มันทำเองได้ตั้งแยกตามหมวดงาน ส่วนเส้นห้ามข้ามจะถามคุณตรงๆ ไม่เดาเอง ตัวตนทุกเวอร์ชันเก็บไว้พร้อมเหตุผล เอากลับเฉพาะบางส่วนได้

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/learn-dark.th.webp">
  <img alt="onboard เสนอกฎพร้อมข้อความต้นทางและตัวเลือกให้ตอบ 4 แบบ ข้างกันคือระดับการทำแทน ทุกหมวดเริ่มที่ถามก่อน" src=".github/readme/learn-light.th.webp">
</picture>

## ทำงานใน repo อื่นให้ และหยุดตรงที่คุณจะหยุด

"ไปแก้ X ใน Y" จะเริ่ม worker แบบ headless ใน git worktree และ branch ของมันเอง ไฟล์ที่คุณเปิดอยู่ไม่ถูกแตะ pre-push hook ยอมให้มัน push แค่ branch ของตัวเอง worker ที่แก้ UI แต่ไม่ได้คลิก หรือแก้โค้ดแต่ไม่ได้ลอง input จะถูกส่งกลับไปตรวจอีกหนึ่งรอบก่อนรายงาน และ production ไม่มีปุ่มอนุมัติ ขั้นนั้นคุณทำเอง

อะไรที่รอคุณจะขึ้นเหนือช่องพิมพ์ หน้าตาเหมือนกันทั้งใน Claude Desktop และในเทอร์มินัล

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-dark.th.webp">
  <img alt="แถบสถานะใน Claude Desktop และในเทอร์มินัล มีการ์ดขออนุมัติและการ์ดคำถามพร้อมปุ่ม แล้วตามด้วยบรรทัดสถานะ" src=".github/readme/band-light.th.webp">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/panel-dark.th.webp">
  <img align="right" width="340" alt="แผง /twin มีการ์ดที่รอคุณ 2 ใบ งานที่รออยู่ใน session อื่นพร้อมปุ่ม Take here งานที่กำลังทำพร้อม subagent และงานที่เสร็จแล้ว" src=".github/readme/panel-light.th.webp">
</picture>

### ทุกงานในแผงเดียว

กด **Open** บนแถบ หรือพิมพ์ `/twin` แผงข้างแชตจะแสดง:

- งานที่รอคุณ ปุ่มเหมือนบนแถบ
- งานที่รออยู่ใน session อื่น กด **Take here** เพื่อย้ายมาทำต่อที่นี่
- งานที่กำลังทำ พร้อม subagent แต่ละตัวว่าทำอะไรอยู่
- งานที่เสร็จแล้ว

[วิธีใช้แถบและแผง →](https://ga-mo.github.io/twin/th/docs/daily-use)

<br clear="right">

## เริ่มใช้

ต้องมี [Bun](https://bun.sh) 1.3 ขึ้นไป, [Claude Code](https://code.claude.com) ที่ login แล้ว และ git ส่วน pstack, Baton หรือ Mac มีก็ใช้ ไม่มีก็ทำงานได้

```bash
curl -fsSL https://ga-mo.github.io/twin/install.sh | sh
```

Windows ใน PowerShell: `irm https://ga-mo.github.io/twin/install.ps1 | iex` installer เช็ก git ลง Bun กับคำสั่ง `claude` ให้ถ้ายังไม่มี clone twin ไว้ที่ `~/my-twin` แล้วรัน setup ให้ วางซ้ำเมื่อไหร่ก็ได้เพื่ออัปเดต ถ้าจะทำเอง:

```bash
git clone https://github.com/GA-MO/twin.git my-twin
cd my-twin
bun install
bun twin.ts setup            # ถามชื่อ agent แล้วตั้งค่าเครื่องให้
```

ไม่เคยใช้เทอร์มินัล: ทำตาม[ติดตั้ง](https://ga-mo.github.io/twin/th/docs/install) 3 ขั้นบน Mac และ Windows (ลงแอป Claude วางคำสั่งบรรทัดเดียว เปิด `my-twin`) หรือเปิด [docs/SETUP.md](docs/SETUP.md)

แล้วเปิดคุยกับ agent ทางใดทางหนึ่ง:

- **Claude Desktop (Mac และ Windows)**: เปิดแอป Claude → แท็บ **Code** → เลือกโฟลเดอร์ (Select folder) แล้วชี้ไปที่โฟลเดอร์ `my-twin` → เริ่มคุยในโฟลเดอร์นั้น ครั้งแรกแอปจะถามว่าไว้ใจโฟลเดอร์นี้ไหม ให้กดไว้ใจ ทุกครั้งที่เปิดคุยในโฟลเดอร์นี้ agent จะโหลดตัวตนของคุณและสรุปงาน (brief) ให้เอง
- **Terminal**: `cd my-twin && claude`

แท็บ Chat ของ Claude Desktop ไม่ได้ต่อกับ agent นี้ ให้ใช้แท็บ Code

ครั้งแรกพิมพ์ `onboard`: agent จะขออนุญาตอ่านประวัติที่คุณเคยคุยกับ Claude ก่อน (ให้หรือไม่ให้ก็ได้) ถ้ามีประวัติเยอะ มันจะเดากฎของคุณจากประวัติแล้วให้คุณกด ถูก / ผิด / แล้วแต่ ถ้ามีน้อย มันจะถามทีละข้อเป็นสถานการณ์จริง ชุดละ 5 ข้อ หยุดได้ทุกเมื่อ จากนั้นมันจะถามเพิ่มวันละ 1-3 ข้อในเรื่องที่ยังรู้จักคุณน้อย

ใช้ claude.ai บนเว็บหรือมือถือเป็นหลัก: Settings → Privacy → Export data แล้วแตกไฟล์ที่ได้ทางอีเมล เอา `conversations.json` ไปวางในโฟลเดอร์ `my-twin/profile/imports/` agent จะถามก่อนอ่าน

<details>
<summary><code>setup</code> ทำอะไรบ้าง (รันซ้ำได้ ผลเหมือนเดิม)</summary>

- เขียน `profile/twin.json`: ชื่อ agent, OS, โฟลเดอร์ code (`--dev <path>`), เครื่องมือที่ตรวจเจอ, collector ที่เปิด
- ลิงก์ `profile/mode` ไปที่ `~/.claude/skills/<ชื่อ>-mode`
- เพิ่ม SessionStart hook หนึ่งตัวใน `~/.claude/settings.json` (hook เดิมของคุณยังอยู่) และบรรทัด import หนึ่งบรรทัดใน `~/.claude/CLAUDE.md` ที่โหลดตัวตนเข้าทุก session หรือใส่ `--scope project` เพื่อให้ hook กับ skill อยู่ใน repo นี้อย่างเดียว เหมาะกับเครื่องที่มี agent อื่นอยู่แล้ว
- เปิดแถบสถานะงาน (mod) ให้ repo นี้ใน `.claude/settings.local.json`
- ตั้งตารางเวลา sync ทุก 10 นาทีและ daily 08:30: launchd บน Mac, cron บน Linux, Task Scheduler บน Windows (`--no-schedule` เพื่อข้าม; Windows ยังไม่ได้ทดสอบบนเครื่องจริง)
- จบด้วย `doctor` ชั้น 1 และ 2 (`--no-doctor` เพื่อข้าม)

</details>

### เช็กว่าพร้อมใช้ และดูรุ่น

```bash
bun twin.ts doctor       # ชั้น 1: เครื่องพร้อมไหม ไม่กี่วินาที
bun twin.ts doctor 2     # ส่งงานจิ๋วให้ worker ใน repo ชั่วคราว แล้วลบทิ้งหมด ราว 1-2 นาที
bun twin.ts doctor 3     # หลัง onboard: เอากฎที่คุณยืนยันแล้ว 3 ข้อมาลองกับสถานการณ์ใหม่
bun twin.ts --version    # รุ่นที่ใช้อยู่
```

แต่ละข้อขึ้น ✓ ผ่าน, ⚠ เตือน หรือ ✗ ไม่ผ่าน ข้อที่ไม่ผ่านมีบรรทัด `แก้:` บอกว่าต้องทำอะไร ชั้น 2 ไม่แตะ project ของคุณ และไม่โผล่ในรายการงานหรือ audit ถ้า doctor ครั้งล่าสุดของชั้นไหนมีข้อไม่ผ่าน brief จะขึ้น ⚠ จนกว่าจะรันชั้นนั้นผ่าน `bun twin.ts update` บอกว่าขยับจากรุ่นไหนไปรุ่นไหนและเปลี่ยนอะไรไม่เกิน 5 บรรทัด จาก [CHANGELOG.md](CHANGELOG.md)

## ใช้ทุกวัน

| พิมพ์ใน claude | ได้ |
|---|---|
| มีอะไรค้าง | ตอบจาก brief |
| จำไว้ว่า … / เตือน … | โน้ตใน `notes/` |
| สรุปประชุม + วางโน้ต | การตัดสินใจ, action, งานที่ต้องส่งต่อ |
| ไปแก้ X ใน &lt;project&gt; | worker ทำใน worktree ของ project นั้น แล้วรายงานกลับ |
| จด feedback: … / improve | ปรับตัวตนและการทำงานจากที่คุณแก้ |

twin พูดได้ทั้งไทยและอังกฤษ ตามภาษาที่คุณพิมพ์ ตั้งแต่สรุปงานจนถึงคำสั่งที่ส่งให้ worker ตั้งเองได้ด้วย `bun twin.ts profile language=th`

`bun twin.ts` (ไม่มี argument) แสดงคำสั่งทั้งหมด บอกว่าผิดตรงไหน `improve` จะปรับตัว ตัวเลขที่มันดูคือสัดส่วนงานที่ส่งไปแล้วคุณไม่ต้องกลับไปแตะอีก

## ข้อมูลของคุณ

`profile/`, `notes/`, `journal/` เป็นของคุณ อยู่ในเครื่องคุณ ไม่ถูก commit ลง branch ที่คุณ `git pull` จาก repo ต้นทาง และไม่ถูก push ไปที่นั่น ทุกชั่วโมง `sync` เก็บ snapshot ไว้ใน ref `refs/twin/backup` ในเครื่อง (ไม่ใช่ branch) ถ้าอยากสำรองนอกเครื่อง: สร้าง repo private แล้ว `git remote add backup <url>` ระบบจะ push ไปเป็น branch `twin-backup` ที่นั่นเอง รูปและวิดีโอใน `notes/` ขึ้นไปที่ repo เดียวกันเป็นไฟล์ของ release แทนการเก็บใน git และลงมาที่เครื่องที่เชื่อมไว้เอง ต้องใช้ repo สำรองที่เป็น private บน GitHub และล็อกอิน [`gh`](https://cli.github.com) แล้ว ถ้าไม่มี ไฟล์พวกนี้อยู่แค่เครื่องนี้ และ `bun twin.ts machines` จะบอก

ใช้ 2 เครื่อง (Mac หรือ Windows): ติดตั้ง twin ในเครื่องที่สอง แล้วรัน `bun twin.ts machines join <url ของ repo สำรอง>` จากนั้นตัวตนและโน้ต sync กันทุกชั่วโมง ย้ายเครื่อง: คำสั่งเดียวกันเติม `--main`

ลบ node_modules ใน repo ที่ไม่แตะ 14 วันและ cache เครื่องมืออัตโนมัติทุกเช้า: เปิดเองด้วย `bun twin.ts profile autoClean=on` (ปิดไว้ก่อน)

API key หรือ token: `bun twin.ts secret <ชื่อ>` เก็บใน Keychain / Credential Manager / libsecret ของเครื่อง ไม่เขียนลงไฟล์

## อ่านต่อ

- [แนวคิด](https://ga-mo.github.io/twin/th/docs/concepts/identity): ตัวตน, brief, dispatch, เพิ่มคำสั่งและ collector ของคุณเอง
- [คำสั่งทั้งหมด](https://ga-mo.github.io/twin/th/docs/reference/cli)
- [การออกแบบ](https://ga-mo.github.io/twin/th/docs/design): ทำไมออกแบบแบบนี้ พร้อมตัวเลขที่วัดได้เบื้องหลังแต่ละการตัดสินใจ ([docs/design.md](docs/design.md))
