"""Build the private, local GEMA preview from the GT export and Supabase local."""
import datetime
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
import zipfile
from pathlib import Path

out = Path(tempfile.gettempdir()) / "gema-property-info"
out.mkdir(exist_ok=True)
with zipfile.ZipFile(sys.argv[1]) as archive:
    r = json.loads(archive.read("rutas.json"))
    o = json.loads(archive.read("operaciones.json"))

def sql(query):
    return json.loads(subprocess.check_output([
        "docker", "exec", "supabase_db_gemadec23", "psql", "-U", "postgres",
        "-d", "postgres", "-Atc", "select json_agg(s) from (" + query + ") s",
    ]).decode()) or []

def norm(value):
    return re.sub("[^A-Z0-9]", "", unicodedata.normalize("NFD", value.upper()))

def by_name(items, field):
    groups = {}
    for item in items:
        groups.setdefault(norm(item[field]), []).append(item)
    return {k:v[0] for k,v in groups.items() if len(v)==1}

def date(value):
    for fmt in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.datetime.strptime(str(value)[:10],fmt).strftime("%d/%m/%Y")
        except ValueError:
            pass
    return "Por validar" if value else None

def clean(value):
    return str(value).strip() if value and str(value).strip() not in ("-", "0") else None

def mobile(value):
    digits = re.sub(r"\D","",str(value))
    return digits[-9:] if re.fullmatch(r"(51)?9\d{8}",digits) else None

def display(name):
    return " ".join(reversed(name.title().split(", "))) if name.isupper() else name

ps = sql("select id,code,name from properties order by name")
buildings = by_name(r["buildings"],"name")
ops = by_name(o,"Inmueble")
aliases = {
    "CENTRO EMPRESARIAL UMAYUQ":"CENTRO DE NEGOCIOS UMAYUQ",
    "EDIFICIO BASADRE 233":"CENTRO EMPRESARIAL BASADRE 233",
    "EDIFICIO VICTOR ANDRES BELAUNDE":"VICTOR ANDRES BELAUNDE",
}
def building_key(p):
    return norm(aliases.get(p["name"],p["name"]))

links = {buildings[building_key(p)]["id"]:dict(id=p["id"],name=buildings[building_key(p)]["short"])
         for p in ps if building_key(p) in buildings}

def make(p):
    key=building_key(p)
    b=buildings.get(key,{})
    op=ops.get(key,{})
    data=b.get("property_details",{})
    variants=next((a["excel_variants"] for a in r["buildings"] if any(norm(v["excel_name"])==key for v in a.get("excel_variants",[]))),[])
    if variants:
        data=by_name(variants,"excel_name").get(key,{})
    people=[]
    def add(name,role,group,**kwargs):
        if clean(name):
            people.append(dict(name=display(name.strip()),group=group,role=role,**kwargs))
    direct=" ".join(re.findall(r"(?<!\d)\d{7}(?!\d)",str(data.get("admin_direct"))))
    email=clean(data.get("admin_email"))
    add(data.get("administrator"),"Administrador","Administración",phone=mobile(data.get("admin_mobile")),
        direct=direct,email=email if email and re.fullmatch(r"[^@\s]+@[^@\s]+",email) else None)
    add(data.get("property_manager"),"Property Manager","Administración")
    add(data.get("service_manager"),"Gerente de servicios","Administración")
    def others(ids):
        return [links[i] for i in ids if i in links and links[i]["id"]!=p["id"]]
    for person in b.get("supervisor_contacts",[]):
        add(person["name"],person["role"].capitalize().replace(" sr"," Sr."),"Supervisión",
            phone=mobile(person["phone"]),shared=others(person.get("serves_ids") or []))
    add(b.get("auditor"),"Auditor","Equipo GEMA")
    note=" ".join(b.get("display_notes",[])).split(", confirmado")[0].rstrip(".")
    if b.get("support")=="Medio turno":
        note="Medio turno"
    elif b.get("support_confirmed") and b.get("support")=="Sin identificado":
        note="Sin supervisor"
    elif b.get("support")=="Con supervisor" and not b.get("supervisor_contacts"):
        note="Supervisor sin identificar"
    if b.get("tecnico_compartido"):
        note="Supervisión y soporte técnico compartidos"
    end=op.get("Cese de Operaciones")
    # A single editable directory entry for multiple administrative roles.
    merged=[]
    for person in people:
        same=next((a for a in merged if person['group']=='Administración' and a['group']==person['group'] and a['name']==person['name']),None)
        if same:
            same['role']+=" · "+person['role']
        else:
            merged.append(person)
    return dict(people=merged, note=note, sourceName=p["name"],sap=data.get("sap"),
        category={"OFFICE":"Oficinas","LOGISTIC":"Logística"}.get(data.get("category")),
        company=op.get("Empresa"),start=date(op.get("Inicio de Operaciones") or data.get("operations_start")),
        end=date(end) if end and str(end).lower()!="vigente" else None,
        services=data.get("services",[]),district=(data.get('district') or b.get('district') or '').title(),
        address=b.get("address"), zone=(data.get("zone") or "").title(), quadrant=data.get("quadrant"),
        leed=(data.get("leed") or "").replace("Leed","LEED"),owner=data.get("owner_type"),
        classification=data.get("classification"), areas=[data.get(k) for k in ("built_area","occupied_area","common_area")],
        paths=[])

inserts=[]
for p in ps:
    sheet=make(p)
    (out/(p["id"]+".json")).write_text(json.dumps(sheet,ensure_ascii=False),encoding="utf8")
    if "--seed" in sys.argv:
        payload=json.dumps(sheet,ensure_ascii=False).encode().hex()
        inserts.append(f"('{p['id']}',convert_from(decode('{payload}','hex'),'UTF8')::jsonb)")
if inserts:
    statement="insert into public.property_information(property_id,sheet) values "+",".join(inserts)+" on conflict(property_id) do nothing; select public.gema_import_property_contacts();"
    subprocess.run(["docker","exec","-i","supabase_db_gemadec23","psql","-X","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],input=statement.encode(),check=True)
print(len(ps),"fichas locales,",len(links),"cruces territoriales")
