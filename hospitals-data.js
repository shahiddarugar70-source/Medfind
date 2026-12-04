/**
 * Multi-Hospital Master Data & Standardized Floor Generator
 * Architecture per hospital:
 * - 3 Floors (Floor 1, Floor 2, Floor 3)
 * - 10 Rooms per floor:
 *     Rooms X01-X06: 10-Bed General Ward (60 beds)
 *     Rooms X07-X09: 1-Bed Personal Private Room (3 beds)
 *     Room  X10    : 5-Bed Semi-Private / ICU Room (5 beds)
 * - Total: 68 beds/floor | 204 beds/hospital | 1,224 beds total
 */

window.HOSPITALS_META = [
  {
    "id": "bapuji",
    "name": "Bapuji Hospital",
    "address": "MCC B Block, Davanagere, Karnataka 577004",
    "phone": "+91 8192-231212",
    "type": "Teaching & Multi-Specialty",
    "rates": {
      "general": 800,
      "personal": 3200,
      "icu": 5500
    }
  },
  {
    "id": "ssims",
    "name": "SSIMS\u2013SPARSH Hospital",
    "address": "NH-4 Bypass Road, Davanagere, Karnataka 577005",
    "phone": "+91 8192-266300",
    "type": "Super Specialty & Trauma",
    "rates": {
      "general": 1200,
      "personal": 4500,
      "icu": 7500
    }
  },
  {
    "id": "narayana",
    "name": "SS Narayana Health Super Specialty Centre",
    "address": "Jnanashankara, NH-4, Davanagere, Karnataka 577005",
    "phone": "+91 8192-266400",
    "type": "Cardiac & Super Specialty",
    "rates": {
      "general": 1400,
      "personal": 5000,
      "icu": 8500
    }
  },
  {
    "id": "chigateri",
    "name": "Chigateri District Hospital",
    "address": "PB Road, Near Bus Stand, Davanagere, Karnataka 577002",
    "phone": "+91 8192-230108",
    "type": "Government District Hospital",
    "rates": {
      "general": 250,
      "personal": 1200,
      "icu": 2000
    }
  },
  {
    "id": "vishwas",
    "name": "Vishwas Super Speciality Hospital",
    "address": "Vidyanagar, Davanagere, Karnataka 577005",
    "phone": "+91 8192-244555",
    "type": "Multi-Specialty Hospital",
    "rates": {
      "general": 1000,
      "personal": 3800,
      "icu": 6200
    }
  },
  {
    "id": "citycentral",
    "name": "City Central Hospital",
    "address": "PJ Extension, Davanagere, Karnataka 577002",
    "phone": "+91 8192-221888",
    "type": "General & Emergency Care",
    "rates": {
      "general": 900,
      "personal": 3500,
      "icu": 5800
    }
  }
];

window.STAFF_ACCOUNTS = [
  { id: "DOC101", pass: "staff123", name: "Dr. Rajesh Kulkarni", role: "Doctor" },
  { id: "NUR202", pass: "staff123", name: "Nurse Kavitha Rao", role: "Nurse" },
  { id: "CMP303", pass: "staff123", name: "Ramesh Gowda", role: "Compounder" }
];

window.AMENITIES_BY_TYPE = {
  general: ["Shared Ward", "24/7 Nursing Station", "Central Oxygen Point", "Visitor Chair"],
  personal: ["Private AC Room", "Attached Washroom", "Attendant Sofa Bed", "TV & Wi-Fi", "Dedicated Nurse Call"],
  icu: ["Multipara Monitor", "Ventilator Ready", "Central Oxygen & Suction", "1:2 ICU Nursing", "24/7 Intensivist"]
};

window.SAMPLE_PATIENTS = [
  "Aarav Sharma", "Lakshmi Devi", "Mohammed Irfan", "Sunita Patil",
  "Basavaraj Naik", "Priya Deshpande", "Raghavendra M.", "Meenakshi Kulkarni",
  "Syed Salman", "Deepa Hegde", "Naveen Kumar", "Anitha Shetty",
  "Harish Gowda", "Fathima Begum", "Prakash Joshi", "Kavya Ramesh"
];

window.SAMPLE_CONDITIONS = [
  "Viral Fever & Observation", "Post-Op Recovery", "Orthopedic Care",
  "Respiratory Monitoring", "Cardiac Observation", "Hypertension Management",
  "Dengue Recovery", "General Medicine"
];

window.generateHospitalDataset = function(hospitalMeta) {
  const beds = [];
  let seedCounter = hospitalMeta.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);

  function pseudoRand() {
    seedCounter = (seedCounter * 9301 + 49297) % 233280;
    return seedCounter / 233280;
  }

  for (let floor = 1; floor <= 3; floor++) {
    for (let roomIdx = 1; roomIdx <= 10; roomIdx++) {
      const roomNum = `${floor}${String(roomIdx).padStart(2, '0')}`;
      let roomType, wardName, bedCount, baseRate;

      if (roomIdx <= 6) {
        roomType = "general";
        wardName = `Floor ${floor} General Ward`;
        bedCount = 10;
        baseRate = hospitalMeta.rates.general;
      } else if (roomIdx <= 9) {
        roomType = "personal";
        wardName = `Floor ${floor} Personal Private`;
        bedCount = 1;
        baseRate = hospitalMeta.rates.personal;
      } else {
        roomType = "icu";
        wardName = `Floor ${floor} Semi-Private / ICU`;
        bedCount = 5;
        baseRate = hospitalMeta.rates.icu;
      }

      for (let b = 1; b <= bedCount; b++) {
        const bedCode = `R${roomNum}-B${b}`;
        const r = pseudoRand();
        let status = "available";
        let patient = null;

        if (r < 0.34) {
          status = "occupied";
          const pName = window.SAMPLE_PATIENTS[Math.floor(pseudoRand() * window.SAMPLE_PATIENTS.length)];
          const cond = window.SAMPLE_CONDITIONS[Math.floor(pseudoRand() * window.SAMPLE_CONDITIONS.length)];
          const days = Math.floor(pseudoRand() * 4) + 1;
          const extra = Math.floor(pseudoRand() * 3) * 450;
          const paid = Math.round((baseRate * days) * 0.5);
          patient = {
            name: pName,
            age: Math.floor(pseudoRand() * 55) + 18,
            phone: "98" + String(Math.floor(10000000 + pseudoRand() * 89999999)),
            condition: cond,
            admittedAt: new Date(Date.now() - days * 86400000).toISOString(),
            days: days,
            extraCharges: extra > 0 ? [{ desc: "Lab & Medicines", amount: extra, date: new Date().toLocaleDateString() }] : [],
            paidAmount: paid,
            admittedBy: "DOC101 (Doctor)"
          };
        } else if (r < 0.40) {
          status = "reserved";
          patient = {
            name: "Reserved Admission",
            age: 40,
            phone: "9900011223",
            condition: "Scheduled Transfer",
            admittedAt: new Date().toISOString(),
            days: 1,
            extraCharges: [],
            paidAmount: 0,
            admittedBy: "NUR202 (Nurse)"
          };
        } else if (r < 0.44) {
          status = "cleaning";
        }

        beds.push({
          id: `${hospitalMeta.id}_${bedCode}`,
          hospitalId: hospitalMeta.id,
          floor,
          roomNumber: roomNum,
          roomType,
          wardName,
          bedNumber: `B${b}`,
          bedCode,
          dailyRate: baseRate,
          status,
          patient,
          updatedAt: new Date().toISOString()
        });
      }
    }
  }

  return {
    hospitalId: hospitalMeta.id,
    beds,
    invoices: [],
    logs: [
      {
        time: new Date().toLocaleString(),
        staff: "SYSTEM",
        role: "System",
        action: `Initialized 204 beds (3 floors x 10 rooms) for ${hospitalMeta.name}`
      }
    ]
  };
};
