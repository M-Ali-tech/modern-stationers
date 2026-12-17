# Modern Stationers – Inventory App (Hissa 1 se 4, poori app)

Ek hi app jo laptop, tablet aur phone par chalti hai. Phone par "install" bhi ho jati hai, offline chalti hai, aur net aane par sab devices ka data mila deti hai (sync).

**Is mein kya hai:**

| Hissa | Screens |
|---|---|
| Sale | New Sale, Quick Sale (POS), Quotation (sale mein badalna), Sales List, Sales Return, Receive Payment, Walk-in Credit |
| Customers | List, New, Profile (bills, ledger, payments) |
| Purchase | New Purchase (freight value ke hisaab se landed cost), Purchase Order (1,00,000 se upar Admin approval), goods receive (poora ya thora), Pay Vendor (bill-wise), Purchase Return, Vendors |
| Inventory | Items, units aur prices, Adjust stock, Transfer Stock, Stock Count (daily 20 random items bhi), Reorder List (seedha purchase), Bulk Price Update, Work Order |
| Paisa | Cash & Bank (har account ka balance aur hisaab), cheques (clear / bounce), expenses, account transfer, Reports (sale, profit, aging, stock value, expenses) |
| Admin | Settings, Users & Roles, Activity Log, Import/Export (Excel CSV), Backup |

Bill print: A4 / A5 / 80mm, PDF, WhatsApp. Purchase, voucher, transfer ke print bhi.

---

## 1. Abhi test karna (5 minute, free)

App ko chalane ke liye usay kisi web address par rakhna hota hai. Sab se aasaan tareeqa **Netlify Drop** hai, jo free hai:

1. Zip kholein. Andar `dist` naam ka folder hai.
2. Browser mein **app.netlify.com/drop** kholein. Free account bana lein (Google se bhi ho jata hai).
3. `dist` folder ko utha kar wahan chhor dein (drag & drop).
4. Ek link mil jayega, maslan `https://xyz.netlify.app`. Yahi aap ki app hai.
5. Is link ko laptop, tablet aur phone par kholein.
   - Phone par install karne ke liye browser menu mein **"Add to Home screen"** dabayein.
   - Laptop par Chrome ke address bar mein install ka nishan aata hai.

**Pehli login:** username `admin`, password `admin123`.
- Login ke foran baad **My Account** mein jaa kar password badal dein.
- Home par **"Load practice data"** dabane se dummy items aur customers aa jate hain, staff practice kar sakta hai.

> Abhi data **sirf usi device** par save hota hai ("Local mode", neeche grey nishan).
> Sab devices ka data milane ke liye step 2 karein.

## 2. Sab devices ka data milana (Supabase, free)

1. **supabase.com** par free account banayein, phir **New project**.
   - Region: Singapore ya Mumbai (Pakistan ke qareeb).
   - Database ka password kahin likh kar rakhein.
2. Project khulne ke baad left menu se **SQL Editor → New query** kholein.
   - Is zip ki file `supabase/schema.sql` ka sara text copy kar ke wahan paste karein, phir **Run**.
3. **Authentication → Users → Add user → Create new user**:
   - Email: dukaan ka koi email, maslan `shop@yourdomain.com`
   - Password: mazboot password
   - **Auto Confirm User** par tick lagayein.
   - Ye ek hi "shop account" hai. Staff ke apne usernames app ke andar bante hain.
4. **Project Settings → API** kholein. Wahan se do cheezein copy karein:
   - **Project URL**
   - **anon public key**
5. App mein **Settings → Sync between devices** mein chaar khane bharein: URL, anon key, shop email, shop password. Phir **Save and sync** dabayein.
6. **Har device par** yahi chaar cheezein ek dafa bharein.
   - Har device ka **device code** alag rakhein (A, B, C…). Ye Settings mein hi hai, taake bill numbers kabhi takrayein nahi, maslan INV-A-00001 aur INV-B-00001.

Neeche patti mein **Online** (hara) aa jaye to sync chal raha hai.
- Net chala jaye to **Offline** (peela) aata hai. Kaam chalta rehta hai, net aane par khud sync ho jata hai.

## 3. Staff users

**Settings → Users & Roles → New User.** Ek bande ke kai roles ho sakte hain.

| Role | Kya kar sakta hai |
|---|---|
| Admin | Sab kuch, cost nazar aati hai, Settings, users |
| Manager | Bill cancel, credit limit se upar aur minimum price se kam ki approval |
| Salesman | Sale, naye customers. Credit limit se upar ka bill approval ke liye jata hai |
| Cashier | Sale, payment lena, cheque clear karna |
| Storekeeper | Items, transfer, stock count, work order |
| Purchaser | Purchase aur purchase order (1,00,000 se upar Admin approve karta hai) |

## 4. Rozana ke kaam (short)

**New Sale**
- Customer ka naam likhein, ↑ ↓ se chunein, Enter dabayein.
- Item likhein ya scan karein:
  - **Tab** dabane se cursor quantity mein jata hai.
  - **Enter** dabane se item add ho kar cursor wapas search mein aa jata hai.
  - `5*` likh kar scan karein to quantity 5.
- **Split payment:** kuch cash, kuch online, ya cheque.
  - Cheque ki date bharein to wo "pending" rehta hai. Clear hone tak paid nahi gina jata.
- Walk-in grahak poore paise na de to **Remarks** zaroori hain.

**Quick Sale (POS)** – counter ka tez bill:
- F2 item · F8 discount · F10 cash · F12 Complete & Print · Esc line hatao.
- Cash likh kar Enter dabayein to bill print ho jata hai aur naya bill khul jata hai.

**Receive Payment**
- Paisa purane bill se pehle clear hota hai. Haath se bhi baant sakte hain.
- Baqi raqam "advance" ban jati hai.

**Tabs**
- Laptop par + se nayi tab, × se band. Alt+T nayi tab, Alt+W band.
- Phone par upar wala number dabane se tabs ki list khulti hai.

**Backup:** Settings → Download backup. Hafte mein ek dafa zaroor karein.

## 5. Baad mein apne server par

- `dist` folder koi bhi web server chala sakta hai (Nginx, Apache, IIS, ya koi bhi hosting).
- Data PostgreSQL mein hai (table `records`). Supabase se backup nikal kar apne PostgreSQL mein daal sakte hain.
- Supabase khud bhi apne server par chalaya ja sakta hai (open source), is liye app mein koi badlaav nahi chahiye hoga.

## 6. Programmer ke liye

```bash
npm install
npm run dev      # test server
npm run build    # dist/ folder banata hai
```

- **Banawat:** React + TypeScript + Vite, data ke liye Dexie (IndexedDB), sync ke liye Supabase, offline aur install ke liye PWA.
- **Code kahan hai:**
  - `src/db.ts`: data ki shakal
  - `src/logic.ts`: hisaab (ledger, stock, bill status, numbers)
  - `src/sync.ts`: sync
  - `src/screens/`: har screen
  - `src/print.tsx`: bill print

## 7. Dhyan rahe

- **Shop account ka password:** har device par save hota hai. Device kho jaye to Supabase mein shop account ka password badal dein aur baqi devices par naya bhar dein.
- **Ek hi record do jagah badla jaye:** jo baad mein save hua, wohi rehta hai.
- **GST/tax:** abhi hisaab mein nahi hai. Kab aur kaise lagana hai, ye tax adviser se confirm kar ke batayein.
- **Cash & Bank:** shuru mein har account ka opening balance Cash & Bank screen par daal dein, warna balance minus mein dikhega.
- **Profit report** andaza hai: cost item ki aaj ki cost se lagti hai. Tax ke liye accountant se check karwayein.

## Update – 17 Dec 2026 (laptop screen)

- **Vendors**: customer jaisa poora hissa. List (type filter), New Vendor (Contact + Account: vendor type, credit limit, terms, opening), profile mein Purchases, Ledger, Payments, Returns aur **Items** tab. Home par "+ New Vendor".
- **Item code**: khud banta hai aur fix rehta hai. ✏️ dabane par hi badalta hai. Doosre item ka code ho to laal error aur save nahi hota.
- **Category**: dropdown, saath "+ Add new category…".
- **Units kholna**: stock ab yaad rakhta hai kitne carton/packet band hain aur kitne loose. Bill par loose kam hon to poochhta hai "kitne packet kholne hain?". Item profile par **Convert units**. Har unit ki cost aur profit item form mein.
- **Retail counter**: role **Counter** (seedha Quick Sale), item setting "Counter stock / Wholesale stock", location **Retail Counter**, galla **Counter Galla**, din kholna aur **Day Close**, bill number **RT-**, udhaar (had Settings mein, us se zyada par Manager approval), report **Retail vs Wholesale**.
- **Menu**: sirf headings; option sath wali side par khulte hain.
- Practice data mein counter login: `counter` / `counter123`.

## Update – 17 Dec 2026 (2) · inFlow-style Sale and Purchase screens

- **New Sale / New Purchase** ab inFlow jaisi: upar Customer/Vendor (chunte hi Contact, Phone, Address khud), Sales rep / Purchaser, Location, Price list; daayein Bill #, Date, Status.
- **Line grid**: code, naam ya barcode likh kar Enter/Tab → item aa jata hai aur cursor agli khali line par. `5*` = qty 5. Arrow keys se cells mein ghoomein. Har line par **#** aur **Item code** (screen aur print dono).
- **Qty par click** → us location ka stock nazar aata hai. Loose kam ho to **usi line par** poochhta hai kitne packet kholne hain.
- **Khali line par Tab** → Paid. Split aur TID/cheque chhupe; "+ Split" aur "⋯" se khulte hain.
- **Complete** sirf save karta hai: poori raqam = **Paid**, warna **Invoiced** (balance customer/vendor ke khate mein). Bill khula rehta hai; **Tab → Print**. **+ New** se naya bill.
- **Advanced** tab (isi screen par): Sale = Order → Pick (stock yahan nikalta hai) → Delivery Note (bina raqam) → Delivered → Invoice → Return → Restock. Purchase = Order → Approval → Receive → Bill → Pay → Return.
- Location har user ki yaad rehti hai; zaroorat par dropdown se badlein.
- Har item naam/code aur har document number (bill, order, purchase, receipt, payment, return) jahan nazar aaye, click karne par wahi khulta hai.
- Tab se jo khana screen se bahar ho, screen khud scroll ho jati hai. Menu dobara kholne par sirf headings.
- **Sign-in screen par practice logins**: ek click se login (admin, manager, salesman, cashier, counter, store, purchaser, delivery; password = username + 123). Password badalte hi wo button hat jata hai.

## Update – 17 Dec 2026 (3) · compact laptop screen
- Laptop par chhota, kasa hua design: header, lines, total aur payment ek screen par. Lambi list ho to sirf lines ka hissa andar scroll hota hai (inFlow ki tarah).
- Item, customer, vendor, bill, order, purchase, receipt aur payment ke links (↗) **naye tab** mein khulte hain. Agar wo pehle se khula ho to usi tab par chale jate hain.
- Totals ki tarteeb: Sub-total → Discount → Delivery charges → Tax → Today's bill → Previous balance → Total due → **Paid (aakhir mein)** → Balance after payment. "Pay today's bill" / "Pay total due".
- Bill se zyada payment purane bills mein lagti hai (receipt khud banti hai, oldest first). Purchase mein bhi isi tarah (vendor payment).
- Sale header mein **credit limit dabba**: limit, purana balance, is bill ke baad, aur kitna aur de sakte hain. Had se upar: laal, aur Manager approval.
- Purchase mein Discount (cost kam karta hai) aur Tax; header mein vendor ka khata.
