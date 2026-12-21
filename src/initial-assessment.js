export const INITIAL_ASSESSMENT_FIELDS = [
  "full_name",
  "date_of_birth_or_age",
  "current_location",
  "nationality_citizenship",
  "marital_status",
  "children",
  "previous_relationship",
  "health_issue",
  "character_issue",
  "family_whereabouts",
  "relatives_partners_in_australia",
  "australian_visa",
  "arrival_date",
  "breach_of_visa_conditions",
  "visa_refusal",
  "visa_cancellation",
  "overstay",
  "immigration_travel_history",
  "current_occupation",
  "occupation_preference",
  "english_test",
  "english_test_type",
  "english_test_date",
  "previous_australian_company_sponsorship",
  "skills_assessment",
  "education_history",
  "work_experience",
];

const QUESTION_TEXT = {
  full_name: {
    id: "Untuk data assessment, boleh tahu nama lengkap sesuai dokumen perjalanan?",
    en: "For the assessment record, may I have your full name as shown on your travel document?",
  },
  date_of_birth_or_age: {
    id: "Boleh tahu tanggal lahir atau usia Anda saat ini?",
    en: "May I have your date of birth or current age?",
  },
  current_location: {
    id: "Saat ini Anda berada di Australia (onshore) atau di luar Australia (offshore)? Boleh sebutkan negara dan kota/negara bagian Anda?",
    en: "Are you currently in Australia (onshore) or outside Australia (offshore)? Please share your country and city/state.",
  },
  nationality_citizenship: {
    id: "Apa kewarganegaraan atau kewarganegaraan yang Anda miliki saat ini?",
    en: "What is your nationality or current citizenship?",
  },
  marital_status: {
    id: "Apa status hubungan Anda saat ini: lajang, de facto, atau menikah?",
    en: "What is your current relationship status: single, de facto, or married?",
  },
  children: {
    id: "Apakah Anda memiliki anak? Jika ya, berapa jumlahnya dan berapa usia masing-masing? Jika tidak, mohon konfirmasi.",
    en: "Do you have children? If yes, how many and what are their ages? If not, please confirm.",
  },
  previous_relationship: {
    id: "Apakah sebelumnya pernah menikah atau memiliki hubungan de facto? Jika ya, boleh ceritakan singkat dan kapan berakhir? Jika tidak, mohon konfirmasi.",
    en: "Have you previously been married or in a de facto relationship? If yes, please briefly share the details and when it ended. If not, please confirm.",
  },
  health_issue: {
    id: "Apakah ada kondisi kesehatan yang perlu diketahui untuk proses visa? Mohon jawab ya atau tidak; jika ya, boleh jelaskan singkat.",
    en: "Is there any health issue relevant to the visa process? Please answer yes or no; if yes, briefly describe it.",
  },
  character_issue: {
    id: "Apakah ada hal terkait character yang perlu diketahui, seperti catatan pidana atau proses hukum? Mohon jawab ya atau tidak; jika ya, boleh jelaskan singkat.",
    en: "Is there any character matter we should know about, such as a criminal record or legal proceedings? Please answer yes or no; if yes, briefly describe it.",
  },
  family_whereabouts: {
    id: "Di mana anggota keluarga inti Anda saat ini tinggal?",
    en: "Where do your immediate family members currently live?",
  },
  relatives_partners_in_australia: {
    id: "Apakah Anda memiliki keluarga atau pasangan di Australia? Jika ya, siapa hubungan mereka dengan Anda dan apa status kewarganegaraan/visanya?",
    en: "Do you have relatives or a partner in Australia? If yes, what is their relationship to you and their citizenship or visa status?",
  },
  australian_visa: {
    id: "Apakah Anda sedang berada di Australia atau pernah ke Australia? Jika ya, visa apa yang sedang atau pernah Anda pegang? Jika tidak pernah, mohon sebutkan agar kami catat tidak berlaku.",
    en: "Are you currently in Australia or have you visited Australia before? If yes, what visa do you currently hold or have held? If never, please confirm so we can record this as not applicable.",
  },
  arrival_date: {
    id: "Kapan tanggal kedatangan Anda ke Australia? Jika belum pernah tiba di Australia, mohon konfirmasi.",
    en: "When did you arrive in Australia? If you have never arrived in Australia, please confirm.",
  },
  breach_of_visa_conditions: {
    id: "Apakah Anda pernah melanggar kondisi visa? Mohon jawab ya atau tidak; jika ya, boleh jelaskan kondisi dan kapan kejadiannya.",
    en: "Have you ever breached visa conditions? Please answer yes or no; if yes, briefly describe the condition and when it happened.",
  },
  visa_refusal: {
    id: "Apakah permohonan visa Anda pernah ditolak? Mohon jawab ya atau tidak; jika ya, sebutkan negara, jenis visa, dan waktunya jika ingat.",
    en: "Has any visa application ever been refused? Please answer yes or no; if yes, share the country, visa type, and date if known.",
  },
  visa_cancellation: {
    id: "Apakah visa Anda pernah dibatalkan? Mohon jawab ya atau tidak; jika ya, sebutkan negara, jenis visa, dan waktunya jika ingat.",
    en: "Has any visa ever been cancelled? Please answer yes or no; if yes, share the country, visa type, and date if known.",
  },
  overstay: {
    id: "Apakah Anda pernah tinggal melebihi masa berlaku visa di negara mana pun? Mohon jawab ya atau tidak; jika ya, sebutkan negara dan perkiraan waktunya.",
    en: "Have you ever overstayed a visa in any country? Please answer yes or no; if yes, share the country and approximate dates.",
  },
  immigration_travel_history: {
    id: "Negara mana saja yang pernah Anda kunjungi? Jika belum pernah bepergian ke luar negeri, mohon konfirmasi.",
    en: "Which countries have you visited? If you have never travelled internationally, please confirm.",
  },
  current_occupation: {
    id: "Apa pekerjaan atau profesi Anda saat ini?",
    en: "What is your current occupation?",
  },
  occupation_preference: {
    id: "Pekerjaan atau bidang apa yang ingin Anda tekuni ke depannya?",
    en: "What occupation or field would you like to pursue?",
  },
  english_test: {
    id: "Apakah Anda pernah mengikuti tes kemampuan Bahasa Inggris resmi? Mohon jawab ya atau tidak.",
    en: "Have you taken an official English test? Please answer yes or no.",
  },
  english_test_type: {
    id: "Tes Bahasa Inggris apa yang Anda ikuti, misalnya IELTS atau PTE?",
    en: "Which English test did you take, such as IELTS or PTE?",
  },
  english_test_date: {
    id: "Kapan Anda mengikuti tes Bahasa Inggris tersebut?",
    en: "When did you take that English test?",
  },
  previous_australian_company_sponsorship: {
    id: "Apakah Anda pernah mendapat sponsorship dari perusahaan Australia? Mohon jawab ya atau tidak; jika ya, sebutkan perusahaan, pekerjaan, dan waktunya.",
    en: "Have you previously been sponsored by an Australian company? Please answer yes or no; if yes, share the company, role, and dates.",
  },
  skills_assessment: {
    id: "Apakah Anda pernah menjalani skills assessment? Mohon jawab ya atau tidak; jika ya, sebutkan bidang/otoritas dan hasilnya jika diketahui.",
    en: "Have you completed a skills assessment? Please answer yes or no; if yes, share the occupation/assessing authority and result if known.",
  },
  education_history: {
    id: "Boleh ceritakan riwayat pendidikan Anda, termasuk kualifikasi, bidang studi, dan tahun selesai?",
    en: "Could you share your education history, including qualifications, field of study, and completion year?",
  },
  work_experience: {
    id: "Boleh ceritakan riwayat pengalaman kerja Anda, termasuk jabatan/bidang dan lama bekerja?",
    en: "Could you share your work history, including roles/fields and how long you worked in each?",
  },
};

const FAMILY_FIELDS_BY_SUBTYPE = {
  visitor_600: [
    "applicant_full_name",
    "applicant_age",
    "applicant_nationality",
    "applicant_current_residence",
    "applicant_previous_australia_visit",
    "applicant_australian_visa",
    "applicant_overseas_travel_history",
    "applicant_immigration_history",
    "applicant_home_country_ties",
    "applicant_occupation_income",
    "applicant_marital_status",
    "applicant_children",
    "applicant_criminal_history",
    "applicant_health_history",
    "applicant_family_whereabouts",
    "visit_purpose",
    "intended_stay_duration",
    "planned_travel_date",
    "applicant_relatives_friends_in_australia",
    "applicant_self_funding_capacity",
    "sponsor_in_australia",
    "sponsor_full_name",
    "sponsor_age",
    "sponsor_australian_status",
    "sponsor_previous_visa_sponsorship",
    "sponsor_current_state",
    "sponsor_employment_income",
    "sponsor_immigration_history",
    "sponsor_criminal_history",
    "sponsor_financial_capacity",
    "sponsor_relationship_to_applicant",
  ],
  partner_visa: [
    "applicant_full_name",
    "applicant_age",
    "applicant_overseas_travel_history",
    "applicant_immigration_history",
    "applicant_occupation_income",
    "applicant_criminal_history",
    "applicant_health_history",
    "applicant_previous_relationship_children",
    "applicant_family_whereabouts",
    "applicant_relatives_in_australia",
    "sponsor_full_name",
    "sponsor_age",
    "sponsor_australian_status",
    "sponsor_citizenship_acquisition",
    "sponsor_employment_income",
    "sponsor_immigration_history",
    "sponsor_previous_visa_sponsorship",
    "sponsor_criminal_history",
    "sponsor_health_history",
    "sponsor_family_whereabouts",
    "sponsor_previous_relationship_children",
    "sponsor_overseas_travel_history",
    "relationship_start",
    "marriage_proposal",
    "marriage_registration",
    "relationship_cohabitation",
    "relationship_genuine_evidence",
    "relationship_shared_finances",
    "relationship_household_responsibilities",
    "relationship_social_recognition",
    "relationship_future_plans",
  ],
  child_101: [
    "child_full_name",
    "child_date_of_birth",
    "child_full_time_student",
    "child_study_details",
    "child_study_start",
    "child_study_gap",
    "child_employment_income",
    "child_financial_dependency",
    "child_relationship_status",
    "child_overseas_travel_history",
    "child_immigration_history",
    "child_criminal_history",
    "child_health_history",
    "child_siblings",
    "child_family_in_australia",
    "sponsor_full_name",
    "sponsor_date_of_birth",
    "sponsor_pr_pathway_grant",
    "sponsor_current_residence",
    "sponsor_employment_income",
    "sponsor_relationship_to_child",
    "sponsor_previous_visa_sponsorship",
    "sponsor_immigration_history",
    "sponsor_criminal_history",
    "sponsor_other_dependants",
  ],
};

const FAMILY_QUESTION_TEXT = {
  applicant_full_name: {
    id: "Boleh tahu nama lengkap pemohon sesuai paspor?",
    en: "What is the applicant's full name as shown on their passport?",
  },
  applicant_age: { id: "Berapa usia pemohon saat ini?", en: "How old is the applicant?" },
  applicant_nationality: { id: "Apa kewarganegaraan pemohon?", en: "What is the applicant's nationality?" },
  applicant_current_residence: { id: "Di negara dan kota mana pemohon saat ini tinggal?", en: "Which country and city does the applicant currently live in?" },
  applicant_previous_australia_visit: { id: "Apakah pemohon pernah mengunjungi Australia? Jawab ya atau tidak.", en: "Has the applicant ever visited Australia? Please answer yes or no." },
  applicant_australian_visa: { id: "Jika pernah ke Australia, visa apa yang dipegang dan kapan? Jika belum pernah, konfirmasi agar dicatat N/A.", en: "If they have visited Australia, which visa did they hold and when? If never, please confirm so this can be recorded as N/A." },
  applicant_overseas_travel_history: { id: "Negara mana saja yang pernah dikunjungi pemohon dan kapan? Jika belum pernah bepergian ke luar negeri, mohon konfirmasi.", en: "Which countries has the applicant visited, and when? If they have never travelled overseas, please confirm." },
  applicant_immigration_history: { id: "Apakah pemohon pernah mengalami penolakan/pembatalan visa atau overstay di negara mana pun? Jawab ya/tidak; jika ya, jelaskan detailnya.", en: "Has the applicant ever had a visa refusal or cancellation, or overstayed in any country? Answer yes/no; if yes, provide details." },
  applicant_home_country_ties: { id: "Apa ikatan atau alasan kuat yang membuat pemohon akan kembali ke negara tempat tinggalnya, misalnya pekerjaan, keluarga, aset, studi, atau usaha?", en: "What ties or compelling reasons would encourage the applicant to return home, such as work, family, assets, study, or business?" },
  applicant_occupation_income: { id: "Apa pekerjaan atau sumber penghasilan pemohon saat ini? Mohon jelaskan singkat.", en: "What is the applicant's current occupation or source of income? Please briefly describe it." },
  applicant_marital_status: { id: "Apa status hubungan pemohon saat ini, misalnya lajang, menikah, de facto, atau bertunangan?", en: "What is the applicant's current relationship status, such as single, married, de facto, or engaged?" },
  applicant_children: { id: "Apakah pemohon memiliki anak? Jika ya, sebutkan jumlah dan usia mereka; jika tidak, mohon konfirmasi.", en: "Does the applicant have children? If yes, provide their number and ages; if not, please confirm." },
  applicant_criminal_history: { id: "Apakah pemohon memiliki riwayat pidana? Jawab ya atau tidak; jika ya, mohon jelaskan.", en: "Does the applicant have any criminal history? Answer yes or no; if yes, please provide details." },
  applicant_health_history: { id: "Apakah pemohon pernah mengalami masalah kesehatan yang signifikan? Jawab ya atau tidak; jika ya, mohon jelaskan.", en: "Has the applicant had any significant health problems? Answer yes or no; if yes, please provide details." },
  applicant_family_whereabouts: { id: "Di mana keluarga pemohon saat ini tinggal, seperti orang tua, saudara, pasangan, atau anak?", en: "Where does the applicant's family currently live, such as parents, siblings, partner, or children?" },
  visit_purpose: { id: "Apa tujuan utama kunjungan pemohon ke Australia?", en: "What is the applicant's primary purpose for visiting Australia?" },
  intended_stay_duration: { id: "Berapa lama pemohon berencana tinggal di Australia?", en: "How long does the applicant intend to stay in Australia?" },
  planned_travel_date: { id: "Kapan pemohon berencana bepergian ke Australia?", en: "When does the applicant plan to travel to Australia?" },
  applicant_relatives_friends_in_australia: { id: "Apakah pemohon memiliki keluarga atau teman di Australia? Jika ya, siapa hubungan mereka dan di mana tinggalnya?", en: "Does the applicant have relatives or friends in Australia? If yes, what is their relationship and where do they live?" },
  applicant_self_funding_capacity: { id: "Jika membiayai sendiri, apakah pemohon bersedia dan mampu menunjukkan saldo bank minimal AUD 5.000 per pemohon? Mohon jawab ya/tidak dan jelaskan kemampuan dananya.", en: "If self-funding, is the applicant willing and able to show at least AUD 5,000 per applicant? Answer yes/no and briefly describe their funds." },
  sponsor_in_australia: { id: "Apakah ada sponsor di Australia untuk kunjungan ini? Jawab ya atau tidak.", en: "Is there a sponsor in Australia for this visit? Please answer yes or no." },
  sponsor_full_name: { id: "Siapa nama lengkap sponsor sesuai dokumen identitasnya?", en: "What is the sponsor's full name as shown on their identity document?" },
  sponsor_age: { id: "Berapa usia sponsor?", en: "How old is the sponsor?" },
  sponsor_australian_status: { id: "Apa status sponsor di Australia: Permanent Resident atau Australian Citizen?", en: "What is the sponsor's status in Australia: Permanent Resident or Australian Citizen?" },
  sponsor_previous_visa_sponsorship: { id: "Apakah sponsor pernah mensponsori orang lain atau menerima sponsorship visa Australia? Jawab ya/tidak; jika ya, mohon jelaskan.", en: "Has the sponsor previously sponsored anyone or received Australian visa sponsorship? Answer yes/no; if yes, provide details." },
  sponsor_current_state: { id: "Di negara bagian Australia mana sponsor tinggal saat ini?", en: "Which Australian state does the sponsor currently live in?" },
  sponsor_employment_income: { id: "Apa pekerjaan dan sumber penghasilan sponsor saat ini?", en: "What is the sponsor's current employment and source of income?" },
  sponsor_immigration_history: { id: "Apakah sponsor pernah mengalami penolakan/pembatalan visa atau overstay di negara mana pun? Jawab ya/tidak; jika ya, mohon jelaskan.", en: "Has the sponsor ever had a visa refusal or cancellation, or overstayed in any country? Answer yes/no; if yes, provide details." },
  sponsor_criminal_history: { id: "Apakah sponsor memiliki riwayat pidana? Jawab ya atau tidak; jika ya, mohon jelaskan.", en: "Does the sponsor have any criminal history? Answer yes or no; if yes, provide details." },
  sponsor_financial_capacity: { id: "Jika sponsor akan membiayai pemohon, apakah sponsor bersedia dan mampu menunjukkan saldo bank minimal AUD 5.000 per pemohon? Jawab ya/tidak dan jelaskan kemampuan dananya.", en: "If financially supporting the applicant, is the sponsor willing and able to show at least AUD 5,000 per applicant? Answer yes/no and briefly describe the funds." },
  sponsor_relationship_to_applicant: { id: "Apa hubungan sponsor dengan pemohon?", en: "What is the sponsor's relationship to the applicant?" },
  applicant_previous_relationship_children: { id: "Sebelum hubungan saat ini, apakah pemohon pernah menikah atau de facto dan memiliki anak? Jika ya, jelaskan hubungan sebelumnya serta jumlah dan usia anak.", en: "Before the current relationship, was the applicant previously married or de facto and did they have children? If yes, describe the relationship and the children." },
  applicant_relatives_in_australia: { id: "Apakah pemohon memiliki keluarga atau kerabat di Australia? Jika ya, mohon jelaskan hubungan mereka.", en: "Does the applicant have relatives or family members in Australia? If yes, please describe their relationship." },
  sponsor_citizenship_acquisition: { id: "Jika sponsor warga negara Australia, apakah kewarganegaraannya diperoleh sejak lahir di Australia atau melalui pengajuan? Jika bukan warga negara, mohon konfirmasi.", en: "If the sponsor is an Australian Citizen, was citizenship acquired by birth in Australia or by application? If not a citizen, please confirm." },
  sponsor_health_history: { id: "Apakah sponsor memiliki masalah kesehatan yang signifikan? Jawab ya atau tidak; jika ya, mohon jelaskan.", en: "Does the sponsor have any significant health issues? Answer yes or no; if yes, provide details." },
  sponsor_family_whereabouts: { id: "Di mana keluarga sponsor, seperti orang tua atau saudara, saat ini tinggal?", en: "Where does the sponsor's family, such as parents or siblings, currently live?" },
  sponsor_previous_relationship_children: { id: "Sebelum hubungan saat ini, apakah sponsor pernah menikah atau de facto dan memiliki anak? Jika ya, mohon jelaskan serta sebutkan usia anak.", en: "Before the current relationship, was the sponsor previously married or de facto and did they have children? If yes, please describe and provide the children's ages." },
  sponsor_overseas_travel_history: { id: "Negara mana saja yang pernah dikunjungi sponsor dan kapan?", en: "Which countries has the sponsor visited, and when?" },
  relationship_start: { id: "Kapan hubungan pemohon dan sponsor resmi dimulai atau mulai berpacaran?", en: "When did the applicant and sponsor's relationship officially begin or when did they start dating?" },
  marriage_proposal: { id: "Jika ada lamaran, kapan itu dilakukan? Jika tidak berlaku, mohon konfirmasi.", en: "If there was a marriage proposal, when did it happen? If not applicable, please confirm." },
  marriage_registration: { id: "Apakah pernikahan tradisional atau agama telah terdaftar secara hukum di negara asal? Jika tidak berlaku, mohon jelaskan status hubungan.", en: "Is the traditional or religious marriage legally registered in the home country? If not applicable, please explain the relationship status." },
  relationship_cohabitation: { id: "Apakah pemohon dan sponsor pernah tinggal bersama? Jika ya, berapa lama dan di alamat mana? Jika belum, mohon konfirmasi.", en: "Have the applicant and sponsor lived together? If yes, for how long and at what address? If not, please confirm." },
  relationship_genuine_evidence: { id: "Bukti apa yang tersedia untuk menunjukkan hubungan yang genuine dan berkelanjutan, misalnya foto atau komunikasi?", en: "What evidence is available to show the relationship is genuine and ongoing, such as photos or communication records?" },
  relationship_shared_finances: { id: "Apakah ada komitmen keuangan bersama, seperti rekening, tagihan, atau pembelian bersama? Jika ya, jelaskan.", en: "Do you share financial commitments, such as accounts, bills, or purchases? If yes, please describe them." },
  relationship_household_responsibilities: { id: "Bagaimana pemohon dan sponsor membagi tanggung jawab rumah tangga?", en: "How do the applicant and sponsor share household responsibilities?" },
  relationship_social_recognition: { id: "Apakah keluarga dan teman mengetahui serta mengakui hubungan ini? Mohon jelaskan singkat.", en: "Do family and friends know about and recognize the relationship? Please briefly explain." },
  relationship_future_plans: { id: "Apa rencana masa depan pemohon dan sponsor sebagai pasangan?", en: "What are the applicant and sponsor's future plans as a couple?" },
  child_full_name: { id: "Apa nama lengkap anak pemohon sesuai paspor?", en: "What is the child's full name as shown on their passport?" },
  child_date_of_birth: { id: "Kapan tanggal lahir anak pemohon?", en: "What is the child's date of birth?" },
  child_full_time_student: { id: "Apakah anak saat ini merupakan siswa/mahasiswa full-time? Jawab ya atau tidak.", en: "Is the child currently a full-time student? Please answer yes or no." },
  child_study_details: { id: "Jika sedang belajar full-time, apa nama institusi, jurusan/kursus, dan semester saat ini? Jika tidak berlaku, konfirmasi.", en: "If studying full-time, what is the institution, course, and current semester? If not applicable, confirm." },
  child_study_start: { id: "Kapan anak mulai menempuh studi tersebut? Jika tidak berlaku, konfirmasi.", en: "When did the child commence those studies? If not applicable, confirm." },
  child_study_gap: { id: "Apakah ada jeda pendidikan lebih dari enam bulan setelah menyelesaikan pendidikan menengah? Jawab ya/tidak; jika ya, jelaskan.", en: "Was there an education gap of more than six months after secondary school? Answer yes/no; if yes, explain." },
  child_employment_income: { id: "Apakah anak saat ini bekerja atau memiliki penghasilan sendiri? Jawab ya/tidak; jika ya, jelaskan pekerjaan dan penghasilannya.", en: "Is the child currently employed or earning income? Answer yes/no; if yes, describe the work and income." },
  child_financial_dependency: { id: "Bagaimana ketergantungan finansial anak kepada sponsor, termasuk biaya kuliah, tempat tinggal, dan kebutuhan hidup yang ditanggung?", en: "How is the child financially dependent on the sponsor, including tuition, accommodation, and living costs covered?" },
  child_relationship_status: { id: "Apakah anak saat ini lajang dan belum pernah menikah atau de facto? Jawab ya/tidak; jika tidak, mohon jelaskan.", en: "Is the child currently single and never married or in a de facto relationship? Answer yes/no; if no, please explain." },
  child_overseas_travel_history: { id: "Negara selain negara asal mana yang pernah dikunjungi anak dan kapan?", en: "Which countries other than the child's home country has the child visited, and when?" },
  child_immigration_history: { id: "Apakah anak pernah mengalami penolakan/pembatalan visa atau overstay di negara mana pun? Jawab ya/tidak; jika ya, jelaskan.", en: "Has the child ever had a visa refusal or cancellation, or overstayed in any country? Answer yes/no; if yes, explain." },
  child_criminal_history: { id: "Apakah anak memiliki riwayat pidana? Jawab ya atau tidak; jika ya, jelaskan.", en: "Does the child have any criminal history? Answer yes or no; if yes, explain." },
  child_health_history: { id: "Apakah anak pernah mengalami masalah kesehatan yang signifikan? Jawab ya/tidak; jika ya, jelaskan.", en: "Has the child had any significant health problems? Answer yes/no; if yes, explain." },
  child_siblings: { id: "Apakah anak memiliki saudara kandung? Jika ya, sebutkan nama, usia, dan lokasi masing-masing; jika tidak, konfirmasi.", en: "Does the child have siblings? If yes, provide each one's name, age, and location; if not, confirm." },
  child_family_in_australia: { id: "Apakah ada anggota keluarga lain yang tinggal di Australia? Jika ya, sebutkan hubungan dan status visa/kewarganegaraannya.", en: "Are any other family members living in Australia? If yes, provide their relationship and visa/citizenship status." },
  sponsor_date_of_birth: { id: "Kapan tanggal lahir sponsor/orang tua?", en: "What is the sponsor/parent's date of birth?" },
  sponsor_pr_pathway_grant: { id: "Jika sponsor adalah Permanent Resident, melalui jalur visa apa PR diperoleh dan kapan visa grant diberikan? Jika bukan PR, konfirmasi statusnya.", en: "If the sponsor is a Permanent Resident, through which visa pathway and when was the grant issued? If not a PR, confirm their status." },
  sponsor_current_residence: { id: "Apakah sponsor saat ini tinggal di Australia atau di luar negeri? Sebutkan negara dan lokasi.", en: "Does the sponsor currently live in Australia or overseas? Please provide the country and location." },
  sponsor_relationship_to_child: { id: "Apakah pemohon anak biologis sponsor? Jika bukan, jelaskan hubungan sponsor dengan anak.", en: "Is the applicant the sponsor's biological child? If not, explain the sponsor's relationship to the child." },
  sponsor_other_dependants: { id: "Apakah ada anggota keluarga lain yang secara finansial bergantung pada sponsor? Jawab ya/tidak; jika ya, jelaskan.", en: "Are any other family members financially dependent on the sponsor? Answer yes/no; if yes, explain." },
};

const FAMILY_SUPPORTING_DOCUMENTS = {
  visitor_600: [
    "Paspor pemohon dan sponsor (jika ada)",
    "Bukti ikatan pemohon dengan negara asal",
    "Bukti hubungan pemohon dan sponsor",
    "Bukti kemampuan finansial pemohon/sponsor",
    "Surat penolakan atau pembatalan visa sebelumnya (jika ada)",
    "Dokumen pendukung lain yang relevan",
  ],
  partner_visa: [
    "Paspor dan dokumen identitas pemohon serta sponsor",
    "Akta nikah (jika berlaku)",
    "Bukti hubungan sebelumnya, termasuk akta nikah/cerai (jika berlaku)",
    "Surat penolakan, pembatalan, atau overstay (jika berlaku)",
    "Bukti kewarganegaraan atau permanent residency sponsor",
    "Bukti hubungan genuine dan berkelanjutan",
    "Linimasa hubungan dan peristiwa penting",
  ],
  child_101: [
    "Paspor pemohon dan sponsor",
    "Akta kelahiran pemohon",
    "Bukti permanent residency/kewarganegaraan sponsor dan visa grant",
    "Bukti pendidikan anak",
    "Surat penolakan, pembatalan, atau overstay (jika berlaku)",
    "Bukti ketergantungan finansial",
    "Bukti pekerjaan dan penghasilan sponsor (jika tersedia)",
  ],
};

export function getFamilySupportingDocuments(subtype) {
  return FAMILY_SUPPORTING_DOCUMENTS[subtype] || [];
}

const FAMILY_SPONSOR_FIELDS = [
  "sponsor_full_name",
  "sponsor_age",
  "sponsor_australian_status",
  "sponsor_previous_visa_sponsorship",
  "sponsor_current_state",
  "sponsor_employment_income",
  "sponsor_immigration_history",
  "sponsor_criminal_history",
  "sponsor_financial_capacity",
  "sponsor_relationship_to_applicant",
];

const FAMILY_YES_NO_FIELDS = new Set([
  "applicant_previous_australia_visit",
  "applicant_relatives_friends_in_australia",
  "applicant_immigration_history",
  "applicant_criminal_history",
  "applicant_health_history",
  "applicant_self_funding_capacity",
  "sponsor_in_australia",
  "sponsor_previous_visa_sponsorship",
  "sponsor_immigration_history",
  "sponsor_criminal_history",
  "sponsor_financial_capacity",
  "sponsor_health_history",
  "child_full_time_student",
  "child_study_gap",
  "child_employment_income",
  "child_relationship_status",
  "child_immigration_history",
  "child_criminal_history",
  "child_health_history",
  "child_siblings",
  "child_family_in_australia",
  "relationship_shared_finances",
  "relationship_cohabitation",
  "sponsor_other_dependants",
]);

const FAMILY_YES_NO_DETAIL_FIELDS = new Set([
  "applicant_criminal_history",
  "applicant_relatives_friends_in_australia",
  "applicant_immigration_history",
  "applicant_health_history",
  "applicant_self_funding_capacity",
  "sponsor_previous_visa_sponsorship",
  "sponsor_immigration_history",
  "sponsor_criminal_history",
  "sponsor_financial_capacity",
  "sponsor_health_history",
  "child_study_gap",
  "child_employment_income",
  "child_immigration_history",
  "child_criminal_history",
  "child_health_history",
  "child_siblings",
  "child_family_in_australia",
  "relationship_shared_finances",
  "relationship_cohabitation",
  "sponsor_other_dependants",
]);

const FAMILY_NA_FIELDS = new Set([
  "applicant_australian_visa",
  "applicant_children",
  "sponsor_citizenship_acquisition",
  "marriage_proposal",
  "marriage_registration",
  "relationship_cohabitation",
  "child_study_details",
  "child_study_start",
]);

const YES_NO_FIELDS = new Set([
  "health_issue",
  "character_issue",
  "breach_of_visa_conditions",
  "visa_refusal",
  "visa_cancellation",
  "overstay",
  "previous_australian_company_sponsorship",
  "skills_assessment",
]);

const YES_NO_FIELDS_WITH_DETAILS = YES_NO_FIELDS;
const NOT_APPLICABLE_ALLOWED_FIELDS = new Set([
  "children",
  "previous_relationship",
  "relatives_partners_in_australia",
  "australian_visa",
  "arrival_date",
  "immigration_travel_history",
  "english_test_type",
  "english_test_date",
]);

function startsWithYes(value) {
  return /^(ya|yes)\b/i.test(String(value || "").trim());
}

function isExplicitNoOrNotApplicable(value) {
  return /^(tidak|no|n\/a|tidak berlaku|not applicable)\b/i.test(String(value || "").trim());
}

function hasYesDetails(value) {
  const detail = String(value || "")
    .trim()
    .replace(/^(ya|yes)\b[\s:,.;-]*/i, "")
    .trim();
  return detail.length > 0;
}

function hasEnglishTestDate(value) {
  return /\b(?:19|20)\d{2}\b/.test(value) ||
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\b/i.test(value);
}

function familyAssessmentFields(subtype) {
  return FAMILY_FIELDS_BY_SUBTYPE[subtype] || [];
}

function activeAssessmentFields(category, subtype, answers = {}) {
  if (category !== "family_visa") return INITIAL_ASSESSMENT_FIELDS;
  const fields = familyAssessmentFields(subtype);
  if (!fields.length) return [];

  return fields.filter((field) => {
    if (
      subtype === "visitor_600" &&
      FAMILY_SPONSOR_FIELDS.includes(field) &&
      isExplicitNoOrNotApplicable(answers.sponsor_in_australia)
    ) {
      return false;
    }
    if (
      subtype === "child_101" &&
      ["child_study_details", "child_study_start"].includes(field) &&
      isExplicitNoOrNotApplicable(answers.child_full_time_student)
    ) {
      return false;
    }
    if (
      subtype === "partner_visa" &&
      field === "sponsor_citizenship_acquisition" &&
      /permanent resident/i.test(String(answers.sponsor_australian_status || ""))
    ) {
      return false;
    }
    return true;
  });
}

function notApplicableAllowed(field, category, subtype, answers) {
  return category === "family_visa"
    ? FAMILY_NA_FIELDS.has(field) ||
      (subtype === "visitor_600" &&
        FAMILY_SPONSOR_FIELDS.includes(field) &&
        isExplicitNoOrNotApplicable(answers?.sponsor_in_australia))
    : NOT_APPLICABLE_ALLOWED_FIELDS.has(field);
}

function canonicalizeNotApplicable(field, value, category, subtype, answers) {
  if (notApplicableAllowed(field, category, subtype, answers) && /^(tidak|no)\b/i.test(value)) {
    return `N/A (confirmed: ${value})`;
  }
  return value;
}

export function isAssessmentFieldComplete(field, value, category = "gsm_working_visa", subtype = null, answers = {}) {
  const answer = String(value || "").trim();
  if (!answer) return false;
  if (
    /^(n\/a|tidak berlaku|not applicable)\b/i.test(answer) &&
    !notApplicableAllowed(field, category, subtype, answers)
  ) {
    return false;
  }

  const isYesNo = YES_NO_FIELDS.has(field) || FAMILY_YES_NO_FIELDS.has(field);
  if (isYesNo) {
    if (!/^(ya|tidak|yes|no)\b/i.test(answer)) return false;
    if (field === "child_relationship_status") {
      return startsWithYes(answer) || hasYesDetails(answer);
    }
    const needsDetails = YES_NO_FIELDS.has(field) || FAMILY_YES_NO_DETAIL_FIELDS.has(field);
    return !needsDetails || !startsWithYes(answer) || hasYesDetails(answer);
  }

  if (field === "children" || field === "applicant_children") {
    if (isExplicitNoOrNotApplicable(answer)) return true;
    return (answer.match(/\d+/g) || []).length >= 2;
  }

  if (field === "previous_relationship" || field === "applicant_previous_relationship_children" || field === "sponsor_previous_relationship_children") {
    return isExplicitNoOrNotApplicable(answer) || hasYesDetails(answer);
  }

  if (field === "relatives_partners_in_australia") {
    if (isExplicitNoOrNotApplicable(answer)) return true;
    return (
      hasYesDetails(answer) &&
      /\b(citizen|citizenship|warga negara|kewarganegaraan|permanent resident|permanent residency|\bpr\b|visa|resident|kewarganegaraan)\b/i.test(answer)
    );
  }

  if (field === "english_test") {
    return /^(ya|tidak|yes|no)\b/i.test(answer);
  }

  if (field === "english_test_type" || field === "english_test_date") {
    return isExplicitNoOrNotApplicable(answer) || answer.length > 0;
  }

  if (field === "current_location") {
    return /\b(onshore|offshore)\b/i.test(answer) && /[,;]/.test(answer);
  }

  if (field === "australian_visa" || field === "applicant_australian_visa") {
    if (isExplicitNoOrNotApplicable(answer)) return true;
    return /\b(visa|subclass|bridging|student|visitor|partner|working holiday)\b|\b\d{3}\b/i.test(answer);
  }

  if (field === "arrival_date") {
    return isExplicitNoOrNotApplicable(answer) || hasEnglishTestDate(answer) || /\d{1,2}[/-]\d{1,2}/.test(answer);
  }

  return true;
}

function setConditionalAnswer(answers, field, value, changedRef) {
  if (answers[field] !== value) {
    answers[field] = value;
    changedRef.value = true;
  }
}

function applyFamilyConditionals(answers, subtype, changedRef) {
  if (subtype === "visitor_600") {
    if (isExplicitNoOrNotApplicable(answers.applicant_previous_australia_visit)) {
      setConditionalAnswer(answers, "applicant_australian_visa", "N/A (belum pernah mengunjungi Australia)", changedRef);
    } else if (startsWithYes(answers.applicant_previous_australia_visit) &&
      String(answers.applicant_australian_visa || "").startsWith("N/A")) {
      setConditionalAnswer(answers, "applicant_australian_visa", null, changedRef);
    }
    if (isExplicitNoOrNotApplicable(answers.sponsor_in_australia)) {
      for (const field of FAMILY_SPONSOR_FIELDS) {
        setConditionalAnswer(answers, field, "N/A (tidak ada sponsor di Australia)", changedRef);
      }
    } else if (startsWithYes(answers.sponsor_in_australia)) {
      for (const field of FAMILY_SPONSOR_FIELDS) {
        if (String(answers[field] || "").startsWith("N/A")) setConditionalAnswer(answers, field, null, changedRef);
      }
    }
  }

  if (subtype === "child_101") {
    if (isExplicitNoOrNotApplicable(answers.child_full_time_student)) {
      for (const field of ["child_study_details", "child_study_start"]) {
        setConditionalAnswer(answers, field, "N/A (bukan siswa/mahasiswa full-time)", changedRef);
      }
    } else if (startsWithYes(answers.child_full_time_student)) {
      for (const field of ["child_study_details", "child_study_start"]) {
        if (String(answers[field] || "").startsWith("N/A")) setConditionalAnswer(answers, field, null, changedRef);
      }
    }
  }

  if (subtype === "partner_visa") {
    if (/permanent resident/i.test(String(answers.sponsor_australian_status || ""))) {
      setConditionalAnswer(answers, "sponsor_citizenship_acquisition", "N/A (sponsor bukan warga negara Australia)", changedRef);
    } else if (/citizen/i.test(String(answers.sponsor_australian_status || "")) &&
      String(answers.sponsor_citizenship_acquisition || "").startsWith("N/A")) {
      setConditionalAnswer(answers, "sponsor_citizenship_acquisition", null, changedRef);
    }
  }
}

export function createAssessmentAnswers(source = {}, category = "gsm_working_visa", subtype = null) {
  const fields = category === "family_visa" ? familyAssessmentFields(subtype) : INITIAL_ASSESSMENT_FIELDS;
  const answers = Object.fromEntries(fields.map((field) => [field, source[field] || null]));
  if (category === "family_visa") applyFamilyConditionals(answers, subtype, { value: false });
  return answers;
}

export function getMissingAssessmentFields(answers = {}, category = "gsm_working_visa", subtype = null) {
  if (category === "family_visa" && !subtype) return ["visa_subcategory"];
  const fields = activeAssessmentFields(category, subtype, answers);
  return fields.filter((field) => !isAssessmentFieldComplete(field, answers[field], category, subtype, answers));
}

export function getAssessmentFormText(answers = {}, lang = "id", category = "gsm_working_visa", subtype = null) {
  const missing = getMissingAssessmentFields(answers, category, subtype);
  if (missing.length === 1 && missing[0] === "visa_subcategory") {
    return familyVisaSubtypeQuestion(lang).question;
  }
  const questionMap = category === "family_visa" ? FAMILY_QUESTION_TEXT : QUESTION_TEXT;
  const questions = missing
    .map((field) => questionMap[field]?.[lang === "en" ? "en" : "id"])
    .filter(Boolean);
  if (!questions.length) return "";
  const title = lang === "en"
    ? "Thank you for sharing that 🙏 To help us understand your situation without asking one question at a time, could you answer the questions below in one reply? If something does not apply, you can write ‘None’ or ‘N/A’."
    : "Terima kasih sudah berbagi 🙏 Supaya kami bisa memahami situasi Anda tanpa bertanya satu per satu, boleh bantu jawab pertanyaan berikut sekaligus? Kalau ada yang tidak sesuai dengan kondisi Anda, cukup tulis “Tidak ada” atau “N/A” ya.";
  return `${title}\n${questions.map((question, index) => `${index + 1}. ${question}`).join("\n")}`;
}

export function assessmentCategoryForVisa(visaCategory) {
  if (["partner-family", "family-immigration-matters", "visitor-tourist"].includes(visaCategory)) return "family_visa";
  if (["skilled-migration", "employer-sponsored", "working-visa-general"].includes(visaCategory)) {
    return "gsm_working_visa";
  }
  return null;
}

export function detectFamilyVisaSubtype(text = "") {
  const lower = String(text).toLowerCase();
  if (/\b(?:subclass\s*|visa\s*)?101\b|\bchild visa\b|\bdependent child visa\b|\bvisa anak\b/.test(lower)) {
    return "child_101";
  }
  if (/\b(?:subclass\s*|visa\s*)?(?:820|801|309|100)\b|\bpartner visa\b|\bvisa pasangan\b|\bvisa partner\b/.test(lower)) {
    return "partner_visa";
  }
  if (/\b(?:subclass\s*|visa\s*)?600\b|\bvisitor visa\b|\btourist visa\b|\bvisa kunjungan\b/.test(lower)) {
    return "visitor_600";
  }
  return null;
}

export function familyVisaSubtypeQuestion(lang = "id") {
  return {
    field: "visa_subcategory",
    question:
      lang === "en"
        ? "Which visa are you asking about: Visitor Visa subclass 600, Partner Visa (820/801 or 309/100), or Child Visa subclass 101?"
        : "Jenis visa yang Anda tanyakan yang mana: Visitor Visa subclass 600, Partner Visa (820/801 atau 309/100), atau Child Visa subclass 101?",
  };
}

export function getNextAssessmentQuestion(answers = {}, lang = "id", category = "gsm_working_visa", subtype = null) {
  if (category === "family_visa" && !subtype) return familyVisaSubtypeQuestion(lang);
  const field = getMissingAssessmentFields(answers, category, subtype)[0];
  if (!field) return null;
  const answer = String(answers[field] || "").trim();
  const yes = startsWithYes(answer);
  if (category === "family_visa") {
    if (
      ((yes && FAMILY_YES_NO_DETAIL_FIELDS.has(field)) ||
        (field === "child_relationship_status" && !yes && !isExplicitNoOrNotApplicable(answer))) &&
      !hasYesDetails(answer)
    ) {
      const base = FAMILY_QUESTION_TEXT[field]?.[lang === "en" ? "en" : "id"];
      return { field, question: base || (lang === "en" ? "Could you briefly provide the details?" : "Boleh jelaskan detailnya secara singkat?") };
    }
    const question = FAMILY_QUESTION_TEXT[field]?.[lang === "en" ? "en" : "id"];
    return question ? { field, question } : null;
  }
  const detailQuestions = {
    health_issue: {
      id: "Terima kasih sudah memberi tahu. Boleh jelaskan kondisi kesehatannya secara singkat?",
      en: "Thank you for letting me know. Could you briefly describe the health issue?",
    },
    character_issue: {
      id: "Terima kasih sudah memberi tahu. Boleh jelaskan situasi atau proses hukumnya secara singkat?",
      en: "Thank you for letting me know. Could you briefly describe the character or legal matter?",
    },
    breach_of_visa_conditions: {
      id: "Boleh ceritakan kondisi visa apa yang dilanggar dan kapan kejadiannya?",
      en: "Could you share which visa condition was breached and when it happened?",
    },
    visa_refusal: {
      id: "Boleh sebutkan negara, jenis visa, dan kapan penolakan itu terjadi?",
      en: "Could you share the country, visa type, and when the refusal happened?",
    },
    visa_cancellation: {
      id: "Boleh sebutkan negara, jenis visa, dan kapan visa tersebut dibatalkan?",
      en: "Could you share the country, visa type, and when the visa was cancelled?",
    },
    overstay: {
      id: "Boleh sebutkan negara dan perkiraan kapan Anda tinggal melebihi masa berlaku visa?",
      en: "Could you share the country and approximate dates of the overstay?",
    },
    previous_australian_company_sponsorship: {
      id: "Boleh ceritakan nama perusahaan, pekerjaan, dan kapan sponsorship tersebut berlangsung?",
      en: "Could you share the company, role, and dates of that sponsorship?",
    },
    skills_assessment: {
      id: "Boleh sebutkan bidang pekerjaan, otoritas penilai, dan hasil skills assessment jika diketahui?",
      en: "Could you share the occupation, assessing authority, and result if known?",
    },
  };
  if (yes && YES_NO_FIELDS_WITH_DETAILS.has(field) && !hasYesDetails(answer)) {
    return { field, question: detailQuestions[field][lang === "en" ? "en" : "id"] };
  }
  if (field === "previous_relationship" && yes && !hasYesDetails(answer)) {
    return {
      field,
      question:
        lang === "en"
          ? "Could you briefly share the details of that previous relationship and when it ended?"
          : "Boleh ceritakan singkat detail hubungan sebelumnya dan kapan hubungan tersebut berakhir?",
    };
  }
  if (field === "relatives_partners_in_australia" && yes && !/\b(citizen|citizenship|warga negara|kewarganegaraan|permanent resident|permanent residency|\bpr\b|visa|resident)\b/i.test(answer)) {
    return {
      field,
      question:
        lang === "en"
          ? "What is their relationship to you, and are they an Australian citizen, permanent resident, or visa holder?"
          : "Apa hubungan mereka dengan Anda, dan apakah mereka warga negara Australia, permanent resident, atau pemegang visa?",
    };
  }
  if (field === "children" && answer && !isExplicitNoOrNotApplicable(answer)) {
    return {
      field,
      question:
        (answer.match(/\d+/g) || []).length === 0
          ? lang === "en"
            ? "How many children do you have, and how old is each one?"
            : "Berapa jumlah anak Anda dan berapa usia masing-masing?"
          : lang === "en"
            ? "How old is each child?"
            : "Berapa usia masing-masing anak?",
    };
  }
  if (field === "current_location" && answer) {
    return {
      field,
      question:
        lang === "en"
          ? "Please confirm whether you are onshore or offshore and the country you are currently in."
          : "Mohon pastikan apakah Anda sedang onshore atau offshore, serta negara tempat Anda berada saat ini.",
    };
  }
  if (field === "australian_visa" && answer && !isExplicitNoOrNotApplicable(answer)) {
    return {
      field,
      question:
        lang === "en"
          ? "Which Australian visa did you hold, and when was it held?"
          : "Visa Australia apa yang Anda pegang, dan kapan masa berlaku visa tersebut?",
    };
  }
  if (field === "arrival_date" && answer && !isExplicitNoOrNotApplicable(answer)) {
    return {
      field,
      question:
        lang === "en"
          ? "Could you share the date or approximate month and year of your arrival?"
          : "Boleh sebutkan tanggal atau perkiraan bulan dan tahun kedatangan Anda?",
    };
  }
  const question = QUESTION_TEXT[field]?.[lang === "en" ? "en" : "id"];
  return question ? { field, question } : null;
}

export function buildAssessmentPayload({
  leadId,
  category,
  answers,
  collectedAt,
  visaSubcategory = null,
  supportingDocuments = null,
}) {
  const normalizedAnswers = createAssessmentAnswers(answers, category, visaSubcategory);
  const payload = {
    lead_id: String(leadId),
    category,
    stage: "pre_consultation",
    assessment_answers: normalizedAnswers,
    missing_fields: getMissingAssessmentFields(normalizedAnswers, category, visaSubcategory),
    collected_at: collectedAt || new Date().toISOString(),
  };
  if (category === "family_visa") {
    payload.visa_subcategory = visaSubcategory;
    payload.supporting_documents = {
      requested: getFamilySupportingDocuments(visaSubcategory),
      received_document_types: supportingDocuments?.receivedDocumentTypes || [],
    };
  }
  return payload;
}

function normalizeEvidenceText(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function mergeAssessmentExtraction(existingAnswers = {}, extraction = {}, userMessages = [], category = "gsm_working_visa", subtype = null) {
  const answers = createAssessmentAnswers(existingAnswers, category, subtype);
  const sourceMessages = (userMessages || []).map(normalizeEvidenceText).filter(Boolean);
  const changedRef = { value: false };

  const fields = category === "family_visa"
    ? familyAssessmentFields(subtype)
    : INITIAL_ASSESSMENT_FIELDS;
  for (const field of fields) {
    const candidate = extraction[field];
    if (!candidate || typeof candidate.value !== "string" || !candidate.value.trim()) continue;
    const evidence = Array.isArray(candidate.evidence) ? candidate.evidence : [];
    const evidenceIsSupported = evidence.some((quote) => {
      const normalizedQuote = normalizeEvidenceText(quote);
      return sourceMessages.some((message) =>
        normalizedQuote.length >= 4
          ? message.includes(normalizedQuote)
          : ["ya", "tidak", "yes", "no"].includes(normalizedQuote) &&
            message.replace(/[.!?,;]+$/g, "") === normalizedQuote
      );
    });
    if (!evidenceIsSupported) continue;

    const nextValue = canonicalizeNotApplicable(field, candidate.value.trim(), category, subtype, answers);
    if (answers[field] !== nextValue) {
      answers[field] = nextValue;
      changedRef.value = true;
    }
  }

  if (category === "family_visa") {
    applyFamilyConditionals(answers, subtype, changedRef);
  } else if (/^(tidak|no)\b/i.test(String(answers.english_test || ""))) {
    for (const field of ["english_test_type", "english_test_date"]) {
      if (answers[field] !== "N/A (belum mengikuti tes)") {
        answers[field] = "N/A (belum mengikuti tes)";
        changedRef.value = true;
      }
    }
  } else if (/^(ya|yes)\b/i.test(String(answers.english_test || ""))) {
    for (const field of ["english_test_type", "english_test_date"]) {
      if (answers[field] === "N/A (belum mengikuti tes)") {
        answers[field] = null;
        changedRef.value = true;
      }
    }
  }

  if (fields.some((field) => (existingAnswers[field] || null) !== answers[field])) {
    changedRef.value = true;
  }
  return { answers, changed: changedRef.value };
}

export async function extractAssessmentUpdates({
  anthropic,
  model,
  currentAnswers,
  userMessages,
  conversationContext = [],
  category = "gsm_working_visa",
  subtype = null,
}) {
  const tool = buildAssessmentExtractionTool(category, subtype);
  const response = await anthropic.messages.create({
    model,
    max_tokens: 3000,
    system: `Extract assessment answers only from explicit statements in the client's messages. Never infer, guess, or treat a missing answer as No. Use empty value and empty evidence when a field is not explicitly answered. You may use assistant messages only to understand which question a short client reply answers; assistant messages are never evidence. ${
      category === "family_visa"
        ? `This assessment is for family visa subtype ${subtype}. For yes/no fields, use exactly "Ya" or "Tidak" and include the client's stated details when required by the question. Preserve applicant and sponsor details as separate fields.`
        : `For GSM yes/no fields (health_issue, character_issue, breach_of_visa_conditions, visa_refusal, visa_cancellation, overstay, previous_australian_company_sponsorship, skills_assessment, english_test), use exactly "Ya" or "Tidak", and include any details the client explicitly gave after "Ya". Include both onshore/offshore and country in current_location. For a positive children answer, include the number and each child's age. For relatives_partners_in_australia, include the relationship and their explicitly stated citizenship/visa status.`
    } Use "N/A" only when the client explicitly confirms that the field does not apply. If the client corrects an earlier answer, use the latest explicit answer. Preserve distinct details; do not turn an unclear answer into a definitive one. Each evidence item must be an exact quote from one of the supplied client messages.`,
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          existing_answers: createAssessmentAnswers(currentAnswers, category, subtype),
          client_messages: userMessages,
          conversation_context: conversationContext,
          instructions: "Return updates for explicitly answered fields. Keep unchanged existing answers when not contradicted; only use evidence quotes from client_messages.",
        }),
      },
    ],
    tools: [tool],
    tool_choice: { type: "tool", name: tool.name },
  });

  const toolUse = response.content.find((block) => block.type === "tool_use" && block.name === tool.name);
  if (!toolUse?.input?.answers) {
    throw new Error("Initial assessment extraction returned no structured answers.");
  }

  return mergeAssessmentExtraction(currentAnswers, toolUse.input.answers, userMessages, category, subtype);
}

export function buildAssessmentExtractionTool(category = "gsm_working_visa", subtype = null) {
  const fields = category === "family_visa"
    ? familyAssessmentFields(subtype)
    : INITIAL_ASSESSMENT_FIELDS;
  const fieldProperties = Object.fromEntries(
    fields.map((field) => [
      field,
      {
        type: "object",
        properties: {
          value: { type: "string", description: "Explicit answer, or empty string if not explicitly answered." },
          evidence: {
            type: "array",
            items: { type: "string" },
            description: "One or more verbatim quotes from the client's messages supporting the answer.",
          },
        },
        required: ["value", "evidence"],
        additionalProperties: false,
      },
    ])
  );

  return {
    name: "extract_initial_assessment",
    description: "Extract only explicitly stated initial-assessment answers from client messages.",
    input_schema: {
      type: "object",
      properties: {
        answers: {
          type: "object",
          properties: fieldProperties,
          required: fields,
          additionalProperties: false,
        },
      },
      required: ["answers"],
      additionalProperties: false,
    },
  };
}
