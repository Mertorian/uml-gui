(function (U) {
  U.EXAMPLES = {
    'Class diagram — shop': `@startuml
title Online Shop

package "Domain" {
  abstract class User {
    -id : UUID
    #email : String
    +login(password : String) : bool
    {abstract} +role() : String
  }

  class Customer {
    -address : Address
    +placeOrder(cart : Cart) : Order
  }

  class Admin {
    +role() : String
    +ban(user : User)
  }

  class Order {
    -id : UUID
    -status : OrderStatus
    +total() : Money
  }

  class OrderLine {
    -qty : int
    -price : Money
  }

  enum OrderStatus {
    NEW
    PAID
    SHIPPED
    CANCELLED
  }
}

package "Catalog" {
  class Product {
    -sku : String
    -name : String
    -price : Money
  }
  interface Searchable {
    +search(q : String) : List<Product>
  }
}

User <|-- Customer
User <|-- Admin
Customer "1" --> "*" Order : places
Order *-- "1..*" OrderLine
OrderLine --> Product
Order ..> OrderStatus
Product ..|> Searchable

note right of Order
  Totals are computed
  from order lines
end note
@enduml
`,
    'Use cases — ATM': `@startuml
left to right direction
actor Customer
actor "Bank Staff" as Staff

rectangle ATM {
  usecase (Withdraw cash) as UC1
  usecase (Check balance) as UC2
  usecase (Deposit) as UC3
  usecase (Authenticate) as Auth
  usecase (Refill machine) as UC4
}

Customer --> UC1
Customer --> UC2
Customer --> UC3
UC1 ..> Auth : <<include>>
UC2 ..> Auth : <<include>>
UC3 ..> Auth : <<include>>
Staff --> UC4
@enduml
`,
    'Components — web app': `@startuml
package "Frontend" {
  component "Web App" as Web
  component "Mobile App" as Mobile
}

node "API Server" {
  component Gateway
  component "Auth Service" as Auth
  component "Order Service" as Orders
}

database "Postgres" as DB
queue "Event Bus" as Bus
cloud "Payment Provider" as Pay

Web --> Gateway : HTTPS
Mobile --> Gateway : HTTPS
Gateway --> Auth
Gateway --> Orders
Orders --> DB
Auth --> DB
Orders -[#e5534b]-> Pay : charge
Orders ..> Bus : publish
@enduml
`,
    'ER diagram — crow\'s foot': "@startuml\n' ER diagram in Information Engineering (crow's foot) notation\nhide circle\nskinparam linetype ortho\n\nentity Customer {\n  *id : number <<generated>>\n  --\n  *name : text\n  email : text\n}\n\nentity Order {\n  *id : number <<generated>>\n  --\n  *customer_id : number <<FK>>\n  placed_at : date\n}\n\nentity OrderLine {\n  *order_id : number <<FK>>\n  *product_id : number <<FK>>\n  --\n  qty : number\n}\n\nentity Product {\n  *id : number <<generated>>\n  --\n  *name : text\n  price : number\n}\n\nentity Address {\n  *id : number\n  --\n  street : text\n}\n\nCustomer ||--o{ Order : places\nOrder ||--|{ OrderLine : contains\nProduct ||--o{ OrderLine : \"appears in\"\nCustomer |o..o| Address\n@enduml\n",
    'ER diagram — Chen': "@startchen\n' ER diagram in Chen notation\nentity PERSON {\n  Name {\n    First\n    Last\n  }\n  SSN <<key>>\n  Age <<derived>>\n  Phone <<multi>>\n}\nentity CAR <<weak>> {\n  VIN <<partial-key>>\n  Model : TEXT\n}\nrelationship OWNS <<identifying>> {\n  Since\n}\nentity \"Driving School\" as SCHOOL {\n  Name <<key>>\n}\nrelationship \"trains at\" as TRAINS {\n}\nentity STUDENT {\n  Level\n}\nentity TEACHER {\n  Salary\n}\nentity VEHICLE {\n}\nOWNS -1- PERSON\nOWNS =N= CAR\nTRAINS -(0,N)- PERSON\nTRAINS -(1,1)- SCHOOL\nPERSON =>= d { STUDENT, TEACHER }\nCAR -<- VEHICLE\n@endchen\n",
  };
})(window.U);
