"""
Official Odisha Districts and Urban Local Bodies (ULBs) Master Data
Contains all 30 districts and their Municipal Corporations, Municipalities, and NACs.
"""

ODISHA_DISTRICTS_ULB_MAP = {
    "Angul": [
        "Angul Municipality",
        "Talcher Municipality",
        "Athamallik NAC"
    ],
    "Balangir": [
        "Balangir Municipality",
        "Titilagarh Municipality",
        "Patnagarh NAC",
        "Kantabanji NAC",
        "Tusura NAC"
    ],
    "Balasore": [
        "Balasore Municipality",
        "Jaleswar Municipality",
        "Soro Municipality",
        "Nilagiri NAC"
    ],
    "Bargarh": [
        "Bargarh Municipality",
        "Barpali NAC",
        "Padampur NAC",
        "Attabira NAC",
        "Bijepur NAC"
    ],
    "Bhadrak": [
        "Bhadrak Municipality",
        "Basudevpur Municipality",
        "Chandabali NAC",
        "Dhamnagar NAC"
    ],
    "Boudh": [
        "Boudhgarh NAC"
    ],
    "Cuttack": [
        "Cuttack Municipal Corporation (CMC)",
        "Choudwar Municipality",
        "Athagarh NAC",
        "Banki NAC"
    ],
    "Deogarh": [
        "Deogarh Municipality"
    ],
    "Dhenkanal": [
        "Dhenkanal Municipality",
        "Bhuban NAC",
        "Hindol NAC",
        "Kamakhyanagar NAC"
    ],
    "Gajapati": [
        "Paralakhemundi Municipality",
        "Kashinagar NAC"
    ],
    "Ganjam": [
        "Berhampur Municipal Corporation (BeMC)",
        "Hinjilicut Municipality",
        "Chhatrapur NAC",
        "Gopalpur NAC",
        "Aska NAC",
        "Bhanjanagar NAC",
        "Bellaguntha NAC",
        "Buguda NAC",
        "Chikiti NAC",
        "Digapahandi NAC",
        "Ganjam NAC",
        "Kabisuryanagar NAC",
        "Khallikote NAC",
        "Kodala NAC",
        "Polasara NAC",
        "Purusottampur NAC",
        "Rambha NAC",
        "Surada NAC"
    ],
    "Jagatsinghpur": [
        "Jagatsinghpur Municipality",
        "Paradeep Municipality"
    ],
    "Jajpur": [
        "Jajpur Municipality",
        "Vyasanagar Municipality"
    ],
    "Jharsuguda": [
        "Jharsuguda Municipality",
        "Brajrajnagar Municipality",
        "Belpahar Municipality"
    ],
    "Kalahandi": [
        "Bhawanipatna Municipality",
        "Dharamgarh NAC",
        "Junagarh NAC",
        "Kesinga NAC"
    ],
    "Kandhamal": [
        "Phulbani Municipality",
        "G. Udayagiri NAC",
        "Balliguda NAC"
    ],
    "Kendrapara": [
        "Kendrapara Municipality",
        "Pattamundai Municipality"
    ],
    "Kendujhar": [
        "Keonjhar Municipality",
        "Barbil Municipality",
        "Joda Municipality",
        "Anandapur Municipality",
        "Champua NAC"
    ],
    "Khordha": [
        "Bhubaneswar Municipal Corporation (BMC)",
        "Khordha Municipality",
        "Jatani Municipality",
        "Balugaon NAC",
        "Banapur NAC"
    ],
    "Koraput": [
        "Koraput Municipality",
        "Jeypore Municipality",
        "Sunabeda Municipality",
        "Kotpad NAC"
    ],
    "Malkangiri": [
        "Malkangiri Municipality",
        "Balimela NAC"
    ],
    "Mayurbhanj": [
        "Baripada Municipality",
        "Rairangpur Municipality",
        "Karanjia NAC",
        "Udala NAC"
    ],
    "Nabarangapur": [
        "Nabarangpur Municipality",
        "Umerkote Municipality"
    ],
    "Nayagarh": [
        "Nayagarh Municipality",
        "Khandapada NAC",
        "Odagaon NAC",
        "Ranpur NAC",
        "Daspalla NAC"
    ],
    "Nuapada": [
        "Khariar Road NAC",
        "Khariar NAC"
    ],
    "Puri": [
        "Puri Municipality",
        "Konark NAC",
        "Pipili NAC",
        "Nimapada NAC"
    ],
    "Rayagada": [
        "Rayagada Municipality",
        "Gunupur Municipality",
        "Gudari NAC"
    ],
    "Sambalpur": [
        "Sambalpur Municipal Corporation (SMC)",
        "Kuchinda NAC",
        "Rairakhol NAC"
    ],
    "Subarnapur": [
        "Sonepur Municipality",
        "Tarbha NAC",
        "Binika NAC"
    ],
    "Sundargarh": [
        "Rourkela Municipal Corporation (RMC)",
        "Rajgangpur Municipality",
        "Sundargarh Municipality",
        "Biramitrapur Municipality"
    ]
}

# Alias mapping for alternate spellings and urban centers
DISTRICT_ALIASES = {
    "nabarangpur": "Nabarangapur",
    "keonjhar": "Kendujhar",
    "sonepur": "Subarnapur",
    "baleswar": "Balasore",
    "debagarh": "Deogarh",
    "bhubaneswar": "Khordha",
    "rourkela": "Sundargarh",
    "berhampur": "Ganjam",
    "baripada": "Mayurbhanj"
}

def normalize_district_name(district_name: str) -> str:
    """Normalizes district name to the standard 30 district keys"""
    if not district_name:
        return ""
    clean = district_name.strip()
    lower = clean.lower()
    if lower in DISTRICT_ALIASES:
        return DISTRICT_ALIASES[lower]
    for standard_name in ODISHA_DISTRICTS_ULB_MAP.keys():
        if standard_name.lower() == lower:
            return standard_name
    return clean

